import * as THREE from 'three';
import { BLOCKS, HOTBAR_BLOCKS } from './blocks.js';

const EXPLORER_ROSTER = [
  { name: 'Lyra', role: 'Alchemist', cloak: 0x7b3fe4, trim: 0xffd166, favKey: 'quartz_ore' },
  { name: 'Orin', role: 'Surveyor', cloak: 0x2b7a78, trim: 0xdef2f1, favKey: 'aether_crystal' },
  { name: 'Bram', role: 'Mason', cloak: 0xb5651d, trim: 0xe6ccb2, favKey: 'oak_planks' },
  { name: 'Sera', role: 'Botanist', cloak: 0x2e8b57, trim: 0x98fb98, favKey: 'crimson_rose' },
  { name: 'Milo', role: 'Magnetist', cloak: 0x3b4d9b, trim: 0x7ee8fa, favKey: 'lodestone' },
  { name: 'Vaelen', role: 'Alchemist', cloak: 0x9e2a2b, trim: 0xf4a261, favKey: 'sulfur_ore' },
  { name: 'Talia', role: 'Mason', cloak: 0x6d597a, trim: 0xe56b6f, favKey: 'cobblestone' },
  { name: 'Rowan', role: 'Botanist', cloak: 0x588157, trim: 0xfefae0, favKey: 'azure_flower' },
  { name: 'Kael', role: 'Surveyor', cloak: 0x1d3557, trim: 0xa8dadc, favKey: 'copper_ore' },
  { name: 'Nyx', role: 'Magnetist', cloak: 0x4a154b, trim: 0x00f5d4, favKey: 'repulsor' },
  { name: 'Elara', role: 'Alchemist', cloak: 0xc8553d, trim: 0xffd500, favKey: 'iron_ore' },
  { name: 'Dorian', role: 'Surveyor', cloak: 0x3a5a40, trim: 0xdad7cd, favKey: 'coal_ore' },
];

const CHAT_TOPICS = {
  Alchemist: [
    'Mixing Quartz & Sulfur yields wonders!',
    'Have you tried the Astral Forge [G]?',
    'Trace minerals hum beneath this ridge.',
    'Coal + Iron reduces cleanly into Wrought Iron!',
  ],
  Surveyor: [
    'The horizon stretches 7x farther now!',
    'I mapped a waterfall beyond the meadow.',
    'Watch the stars align on causal ticks!',
    'High ground gives a clear view of the torus.',
  ],
  Mason: [
    'Bridging streams keeps travel dry.',
    'Basalt and Oak make sturdy shelters.',
    'Storms ahead—best keep a roof nearby!',
    'Care to build a tower with uncreated stone?',
  ],
  Botanist: [
    'Water restores barren earth into grass!',
    'The crimson roses thrive after rain.',
    'Even dry scrub holds volatile potential.',
    'Every biome blooms when water flows.',
  ],
  Magnetist: [
    'Lodestones pull ferrous ores across air!',
    'Repulsors launch loose blocks skyward!',
    'Magnetic polarity bends local matter.',
    'Check the metric field around heavy ore!',
  ],
};

function makeLabelSprite(text, bgColor = 'rgba(14,18,28,0.78)', textColor = '#ffffff') {
  const canvas = document.createElement('canvas');
  canvas.width = 360;
  canvas.height = 56;
  const ctx = canvas.getContext('2d');
  ctx.font = 'bold 21px "Courier New", monospace';
  const metrics = ctx.measureText(text);
  const w = Math.min(348, Math.max(90, metrics.width + 24));
  const x = (360 - w) / 2;

  ctx.fillStyle = bgColor;
  ctx.fillRect(x, 8, w, 38);
  ctx.strokeStyle = 'rgba(255,255,255,0.45)';
  ctx.lineWidth = 2;
  ctx.strokeRect(x, 8, w, 38);

  ctx.fillStyle = textColor;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, 180, 27, 336);

  const tex = new THREE.CanvasTexture(canvas);
  tex.minFilter = THREE.LinearFilter;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  sprite.scale.set(3.2, 0.5, 1);
  return { sprite, canvas, ctx, tex };
}

export class ExplorerManager {
  constructor(scene, world, callbacks = {}) {
    this.scene = scene;
    this.world = world;
    this.callbacks = callbacks;
    this.explorers = new Map();
    this.animTime = 0;
  }

  seedLocalExplorers(spawnPos) {
    this.clear();
    EXPLORER_ROSTER.forEach((profile, idx) => {
      // Place the first 4 explorers relatively close to spawn so player meets them naturally
      let tx, tz;
      if (idx < 4) {
        const angle = (idx / 4) * Math.PI * 2 + 0.4;
        const dist = 12 + idx * 6;
        tx = this.world.wrapX(spawnPos.x + Math.cos(angle) * dist);
        tz = this.world.wrapZ(spawnPos.z + Math.sin(angle) * dist);
      } else {
        tx = this.world.wrapX(36 + idx * 43);
        tz = this.world.wrapZ(44 + idx * 61);
      }

      const groundY = this.findSurfaceY(tx, tz);
      this.upsertExplorer({
        id: idx + 1,
        name: profile.name,
        role: profile.role,
        cloak: profile.cloak,
        trim: profile.trim,
        favKey: profile.favKey,
        x: tx + 0.5,
        y: groundY,
        z: tz + 0.5,
        yaw: idx * 1.1,
        speech: `Exploring as ${profile.role}...`,
        speechTimer: 3.5,
        socialCooldown: 4 + idx,
        pauseTimer: 0,
        actionTimer: 2 + (idx % 4),
        walking: true,
      });
    });
  }

  findSurfaceY(x, z) {
    for (let y = this.world.sizeY - 2; y >= 1; y--) {
      if (this.world.isSolid(x, y, z)) return y + 1;
    }
    return this.world.seaLevel + 1;
  }

  syncFromServer(list) {
    const activeIds = new Set();
    for (const dto of list) {
      activeIds.add(dto.id);
      const profile = EXPLORER_ROSTER[(dto.id - 1) % EXPLORER_ROSTER.length];
      this.upsertExplorer({
        id: dto.id,
        name: dto.name,
        role: dto.role,
        cloak: profile.cloak,
        trim: profile.trim,
        favKey: profile.favKey,
        x: dto.x,
        y: dto.y,
        z: dto.z,
        yaw: dto.yaw,
        speech: dto.speech || '',
        speechTimer: dto.speech ? 4.0 : 0,
        walking: true,
      });
    }
    for (const [id, entry] of this.explorers.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.mesh);
        this.explorers.delete(id);
      }
    }
  }

  upsertExplorer(data) {
    let entry = this.explorers.get(data.id);
    if (!entry) {
      const built = this.createExplorerMesh(data);
      this.scene.add(built.group);
      entry = {
        data: { ...data },
        renderPos: { x: data.x, y: data.y, z: data.z, yaw: data.yaw },
        mesh: built.group,
        parts: built.parts,
        nameTag: built.nameTag,
        speechTag: built.speechTag,
        lastSpeechText: '',
      };
      this.explorers.set(data.id, entry);
    } else {
      const prevSpeech = entry.data.speech;
      Object.assign(entry.data, data);
      if (data.speech && data.speech !== prevSpeech) {
        entry.data.speechTimer = 4.2;
      }
    }
    this.updateSpeechSprite(entry);
  }

  updateSpeechSprite(entry) {
    const text = entry.data.speech || '';
    if (!text) {
      entry.speechTag.sprite.visible = false;
      entry.lastSpeechText = '';
      return;
    }
    entry.speechTag.sprite.visible = true;
    if (text === entry.lastSpeechText) return;
    entry.lastSpeechText = text;

    const { canvas, ctx, tex } = entry.speechTag;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.font = 'bold 18px "Courier New", monospace';
    const w = Math.min(352, Math.max(100, ctx.measureText(text).width + 24));
    const x = (360 - w) / 2;
    ctx.fillStyle = 'rgba(24, 30, 44, 0.9)';
    ctx.fillRect(x, 6, w, 40);
    ctx.strokeStyle = '#ffd166';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, 6, w, 40);
    ctx.fillStyle = '#fff8dc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 180, 26, 340);
    tex.needsUpdate = true;
  }

  createExplorerMesh(data) {
    const group = new THREE.Group();
    const cloakMat = new THREE.MeshLambertMaterial({ color: data.cloak || 0x3d5a80 });
    const trimMat = new THREE.MeshLambertMaterial({ color: data.trim || 0xffd166 });
    const skinMat = new THREE.MeshLambertMaterial({ color: 0xe2b38c });
    const darkMat = new THREE.MeshLambertMaterial({ color: 0x22262e });

    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.72, 0.34), cloakMat);
    torso.position.y = 1.02;

    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.59, 0.12, 0.37), trimMat);
    belt.position.y = 0.76;

    const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), skinMat);
    head.position.y = 1.63;

    const hat = new THREE.Mesh(new THREE.BoxGeometry(0.54, 0.16, 0.54), trimMat);
    hat.position.y = 1.88;

    const legGeo = new THREE.BoxGeometry(0.22, 0.64, 0.24);
    const leftLeg = new THREE.Mesh(legGeo, darkMat);
    leftLeg.position.set(-0.14, 0.32, 0);
    const rightLeg = new THREE.Mesh(legGeo, darkMat);
    rightLeg.position.set(0.14, 0.32, 0);

    const armGeo = new THREE.BoxGeometry(0.18, 0.62, 0.2);
    const leftArm = new THREE.Mesh(armGeo, cloakMat);
    leftArm.position.set(-0.39, 1.04, 0);
    const rightArm = new THREE.Mesh(armGeo, cloakMat);
    rightArm.position.set(0.39, 1.04, 0);

    const heldItem = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.22, 0.22), trimMat);
    heldItem.position.set(0, -0.32, -0.14);
    rightArm.add(heldItem);

    const nameTag = makeLabelSprite(`${data.name} • ${data.role}`);
    nameTag.sprite.position.set(0, 2.38, 0);

    const speechTag = makeLabelSprite('', 'rgba(24,30,44,0.9)', '#fff8dc');
    speechTag.sprite.position.set(0, 2.86, 0);
    speechTag.sprite.scale.set(4.1, 0.62, 1);
    speechTag.sprite.visible = false;

    group.add(torso, belt, head, hat, leftLeg, rightLeg, leftArm, rightArm, nameTag.sprite, speechTag.sprite);
    return {
      group,
      parts: { leftLeg, rightLeg, leftArm, rightArm, head },
      nameTag,
      speechTag,
    };
  }

  setSpeech(entry, text, duration = 4.5) {
    entry.data.speech = text;
    entry.data.speechTimer = duration;
    this.updateSpeechSprite(entry);
  }

  /**
   * Offline autonomous simulation: explore, interact with blocks, respond to weather,
   * and meet/co-create with other explorers.
   */
  stepLocal(dt, observerPos, weatherKey) {
    const list = Array.from(this.explorers.values());
    const idWater = this.world.idOf('water');

    for (const entry of list) {
      const e = entry.data;
      if (e.speechTimer > 0) {
        e.speechTimer -= dt;
        if (e.speechTimer <= 0) {
          e.speech = '';
          this.updateSpeechSprite(entry);
        }
      }
      if (e.socialCooldown > 0) e.socialCooldown -= dt;

      // Explorer-to-Explorer social interaction
      if (e.pauseTimer > 0) {
        e.pauseTimer -= dt;
        e.walking = false;
        continue;
      }

      if (e.socialCooldown <= 0) {
        for (const otherEntry of list) {
          const o = otherEntry.data;
          if (o.id === e.id || o.pauseTimer > 0) continue;
          const dx = this.world.shortestDelta(o.x, e.x, this.world.sizeX);
          const dz = this.world.shortestDelta(o.z, e.z, this.world.sizeZ);
          if (dx * dx + dz * dz < 20) {
            // Face each other and interact!
            e.yaw = Math.atan2(-dx, -dz);
            o.yaw = Math.atan2(dx, dz);
            e.pauseTimer = 3.2;
            o.pauseTimer = 3.2;
            e.socialCooldown = 18;
            o.socialCooldown = 18;
            e.walking = false;
            o.walking = false;

            const topics = CHAT_TOPICS[e.role] || ['Hello fellow explorer!'];
            const line = topics[Math.floor(Math.random() * topics.length)];
            this.setSpeech(entry, `To ${o.name}: ${line}`, 4.5);
            this.setSpeech(otherEntry, `${e.name}, let's test ${o.favKey.replace('_', ' ')}!`, 4.5);

            // If close to player, play explorer chime & optionally perform joint block reaction
            const pDx = this.world.shortestDelta(e.x, observerPos.x, this.world.sizeX);
            const pDz = this.world.shortestDelta(e.z, observerPos.z, this.world.sizeZ);
            if (pDx * pDx + pDz * pDz < 1600 && this.callbacks.onExplorerChime) {
              this.callbacks.onExplorerChime();
            }

            // Joint world craft/reaction between two explorers!
            this.performJointExplorerCraft(e, o, observerPos);
            break;
          }
        }
      }

      if (e.pauseTimer > 0) continue;

      // Move forward across terrain
      e.walking = true;
      const speed = (weatherKey === 'storm' || weatherKey === 'blizzard') ? 1.5 : 2.1;
      e.yaw += (Math.sin(this.animTime * 0.6 + e.id * 3.1) * 0.45) * dt;
      const nx = ((e.x - Math.sin(e.yaw) * speed * dt) % this.world.sizeX + this.world.sizeX) % this.world.sizeX;
      const nz = ((e.z - Math.cos(e.yaw) * speed * dt) % this.world.sizeZ + this.world.sizeZ) % this.world.sizeZ;

      const wx = Math.floor(nx);
      const wz = Math.floor(nz);
      const groundY = this.findSurfaceY(wx, wz);
      const inWater = this.world.isFluid(wx, this.world.seaLevel, wz);

      if (inWater && e.role === 'Mason') {
        // Mason places oak planks bridge across shallow water!
        const idPlanks = this.world.idOf('oak_planks');
        if (this.world.getBlock(wx, this.world.seaLevel, wz) === idWater) {
          this.world.setBlock(wx, this.world.seaLevel, wz, idPlanks, observerPos);
          this.setSpeech(entry, 'Building a timber bridge!', 3.2);
          e.x = nx;
          e.z = nz;
          e.y = this.world.seaLevel + 1;
        }
      } else if (inWater) {
        // Swim across or turn around
        e.x = nx;
        e.z = nz;
        e.y = this.world.seaLevel + 0.1;
      } else if (Math.abs(groundY - e.y) <= 1.6) {
        e.x = nx;
        e.z = nz;
        e.y = groundY;
      } else {
        e.yaw += Math.PI * 0.65;
      }

      // Periodic world interaction per explorer role
      e.actionTimer -= dt;
      if (e.actionTimer <= 0) {
        e.actionTimer = 6.5 + Math.random() * 6.0;
        this.performRoleWorldAction(entry, observerPos, weatherKey);
      }
    }
  }

  performRoleWorldAction(entry, observerPos, weatherKey) {
    const e = entry.data;
    const wx = this.world.wrapX(e.x);
    const wz = this.world.wrapZ(e.z);
    const wy = Math.max(2, Math.floor(e.y));

    if (weatherKey === 'storm' || weatherKey === 'blizzard' || weatherKey === 'sandstorm') {
      // Build a quick 2-high cairn/shelter post during severe weather
      const idPlanks = this.world.idOf('oak_planks');
      const sx = this.world.wrapX(wx + 1);
      if (this.world.getBlock(sx, wy + 2, wz) === 0) {
        this.world.setBlock(sx, wy + 2, wz, idPlanks, observerPos);
        this.setSpeech(entry, `Taking cover from ${weatherKey}!`, 3.6);
        return;
      }
    }

    if (e.role === 'Botanist') {
      const below = this.world.getBlock(wx, wy - 1, wz);
      if (below === this.world.idOf('grass') && this.world.getBlock(wx, wy, wz) === 0) {
        const flowerKeys = ['dandelion', 'crimson_rose', 'azure_flower', 'emerald_fern'];
        const pick = flowerKeys[Math.floor(Math.random() * flowerKeys.length)];
        this.world.setBlock(wx, wy, wz, this.world.idOf(pick), observerPos);
        this.setSpeech(entry, `Planted ${pick.replace('_', ' ')}!`, 3.4);
      } else if (below === this.world.idOf('barren_dirt')) {
        this.world.setBlock(wx, wy, wz, this.world.idOf('water'), observerPos, 4);
        this.setSpeech(entry, 'Irrigating barren soil!', 3.4);
      }
    } else if (e.role === 'Surveyor') {
      if (wy >= this.world.seaLevel + 5 && this.world.getBlock(wx, wy, wz) === 0) {
        this.world.setBlock(wx, wy, wz, this.world.idOf('quartz_ore'), observerPos);
        this.setSpeech(entry, `Marked summit at y=${wy}!`, 3.4);
      }
    } else if (e.role === 'Alchemist') {
      const sx = this.world.wrapX(wx + 1);
      const idA = this.world.idOf(e.favKey);
      const pairKey = e.favKey === 'quartz_ore' ? 'coal_ore' : e.favKey === 'sulfur_ore' ? 'nitre_ore' : 'copper_ore';
      const idB = this.world.idOf(pairKey);
      if (this.world.getBlock(wx, wy, wz) === 0 && this.world.getBlock(sx, wy, wz) === 0) {
        this.world.setBlock(wx, wy, wz, idA, observerPos);
        this.world.setBlock(sx, wy, wz, idB, observerPos);
        const res = this.world.advanceCausalStepLocal(wx, wy, wz, observerPos);
        if (res.createdMatters.length && this.callbacks.onNewUncreated) {
          res.createdMatters.forEach((m) => this.callbacks.onNewUncreated(m.block));
        }
        this.setSpeech(entry, 'Catalyzing field synthesis!', 3.8);
      }
    } else if (e.role === 'Magnetist') {
      if (this.world.getBlock(wx, wy, wz) === 0) {
        const emId = this.world.idOf(e.favKey);
        this.world.setBlock(wx, wy, wz, emId, observerPos);
        this.setSpeech(entry, 'Testing magnetic polarity!', 3.2);
      }
    }
  }

  performJointExplorerCraft(e1, e2, observerPos) {
    const wx = this.world.wrapX(e1.x);
    const wz = this.world.wrapZ(e1.z);
    const wy = Math.max(2, Math.floor(e1.y));
    const nx = this.world.wrapX(wx + 1);
    const id1 = this.world.idOf(e1.favKey);
    const id2 = this.world.idOf(e2.favKey);
    if (id1 && id2 && this.world.getBlock(wx, wy, wz) === 0 && this.world.getBlock(nx, wy, wz) === 0) {
      this.world.setBlock(wx, wy, wz, id1, observerPos);
      this.world.setBlock(nx, wy, wz, id2, observerPos);
      const res = this.world.advanceCausalStepLocal(wx, wy, wz, observerPos);
      if (res.createdMatters.length && this.callbacks.onNewUncreated) {
        res.createdMatters.forEach((m) => this.callbacks.onNewUncreated(m.block));
      }
    }
  }

  /**
   * Player presses [F] to greet/trade/co-create with the nearest visible explorer
   */
  interactWithNearest(player, observerPos) {
    let best = null;
    let bestDistSq = 49; // 7-block interaction radius
    for (const entry of this.explorers.values()) {
      const e = entry.data;
      const dx = this.world.shortestDelta(e.x, observerPos.x, this.world.sizeX);
      const dy = e.y - observerPos.y;
      const dz = this.world.shortestDelta(e.z, observerPos.z, this.world.sizeZ);
      const dSq = dx * dx + dy * dy + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = entry;
      }
    }
    if (!best) return null;

    const e = best.data;
    const dx = this.world.shortestDelta(observerPos.x, e.x, this.world.sizeX);
    const dz = this.world.shortestDelta(observerPos.z, e.z, this.world.sizeZ);
    e.yaw = Math.atan2(-dx, -dz);
    e.pauseTimer = 5.0;

    // Gift a useful or discovered block into player's active hotbar slot, or share wisdom
    const discovered = Object.values(BLOCKS).filter((b) => b.discovered);
    const giftBlock = discovered.length > 0 && Math.random() < 0.45
      ? discovered[Math.floor(Math.random() * discovered.length)]
      : BLOCKS[this.world.idOf(e.favKey)];

    if (giftBlock && player) {
      HOTBAR_BLOCKS[player.selectedSlot] = giftBlock.id;
      this.setSpeech(best, `Friend! Take this ${giftBlock.name}!`, 5.0);
    } else {
      const topics = CHAT_TOPICS[e.role] || ['Safe travels across the manifold!'];
      this.setSpeech(best, topics[Math.floor(Math.random() * topics.length)], 5.0);
    }

    if (this.callbacks.onExplorerChime) this.callbacks.onExplorerChime();
    return { explorer: e, giftBlock };
  }

  updateProjection(observerPos, dt = 0.016) {
    this.animTime += dt;
    const viewDist = 364;
    const lerpAlpha = Math.min(1, dt * 8.0);

    for (const entry of this.explorers.values()) {
      const e = entry.data;
      const rp = entry.renderPos;

      const stepDx = this.world.shortestDelta(e.x, rp.x, this.world.sizeX);
      const stepDz = this.world.shortestDelta(e.z, rp.z, this.world.sizeZ);
      rp.x = ((rp.x + stepDx * lerpAlpha) % this.world.sizeX + this.world.sizeX) % this.world.sizeX;
      rp.z = ((rp.z + stepDz * lerpAlpha) % this.world.sizeZ + this.world.sizeZ) % this.world.sizeZ;
      rp.y += (e.y - rp.y) * lerpAlpha;
      rp.yaw += (e.yaw - rp.yaw) * lerpAlpha;

      const relDx = this.world.shortestDelta(rp.x, observerPos.x, this.world.sizeX);
      const relDz = this.world.shortestDelta(rp.z, observerPos.z, this.world.sizeZ);
      if (Math.abs(relDx) > viewDist || Math.abs(relDz) > viewDist) {
        entry.mesh.visible = false;
        continue;
      }
      entry.mesh.visible = true;
      const projX = observerPos.x + relDx;
      const projZ = observerPos.z + relDz;
      const projY = this.world.applyCurvature(rp.y, relDx, relDz);
      entry.mesh.position.set(projX, projY, projZ);
      entry.mesh.rotation.y = rp.yaw;

      // Animate walk or idle wave
      const swing = e.walking ? Math.sin(this.animTime * 7.5 + e.id) * 0.55 : 0;
      entry.parts.leftLeg.rotation.x = swing;
      entry.parts.rightLeg.rotation.x = -swing;
      entry.parts.leftArm.rotation.x = -swing * 0.8;
      entry.parts.rightArm.rotation.x = e.pauseTimer > 0
        ? -0.9 + Math.sin(this.animTime * 8) * 0.25
        : swing * 0.8;
    }
  }

  clear() {
    for (const entry of this.explorers.values()) {
      this.scene.remove(entry.mesh);
    }
    this.explorers.clear();
  }
}
