import * as THREE from 'three';
import {
  BLOCKS,
  BLOCKS_BY_KEY,
  HOTBAR_BLOCKS,
  WORLD_SHADER_UNIFORMS,
  loadChemistryData,
  registerDiscoveredMatter,
} from './blocks.js';
import { VoxelWorld } from './world.js';
import { PlayerController } from './player.js';
import { NetworkClient } from './network.js';
import { CelestialDome } from './celestial.js';
import { FaunaManager } from './fauna.js';
import { ExplorerManager } from './explorers.js';
import { WeatherSystem } from './weather.js';
import { SoundEngine } from './audio.js';
import { UIManager } from './ui.js';
import { PlayerInventory, ITEMS as ITEM_DEFS, CROPS_CONFIG, loadWorkstationsData } from './items.js';
import { CropManager } from './crops.js';
import { CraftingSystem } from './crafting.js';
import { InventionManager, InventionLab } from './inventions.js';
import { PolyblockManager } from './polyblocks.js';
import { LightingManager } from './lighting.js';
import { CommandSystem } from './commands.js';
import { MenuController } from './menu.js';

function sampleWaterProximity(world, pos) {
  let count = 0;
  const px = Math.floor(pos.x);
  const py = Math.floor(pos.y);
  const pz = Math.floor(pos.z);
  for (let dy = -2; dy <= 2; dy++) {
    for (let dz = -4; dz <= 4; dz += 2) {
      for (let dx = -4; dx <= 4; dx += 2) {
        if (world.isFluid(px + dx, py + dy, pz + dz)) count++;
      }
    }
  }
  return Math.min(1, count / 18);
}

async function bootstrap() {
  const response = await fetch('./data/chemistry.json');
  const chemJson = await response.json();
  loadChemistryData(chemJson);
  const stationResponse = await fetch('./data/workstations.json');
  loadWorkstationsData(await stationResponse.json());

  const canvas = document.getElementById('game-canvas');
  const menuOverlay = document.getElementById('menu-overlay');
  const hud = document.getElementById('hud');
  const playBtn = document.getElementById('play-btn');

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));

  const scene = new THREE.Scene();
  const skyColor = new THREE.Color(0x6da4ff);
  scene.background = skyColor;
  // 7x expanded viewing range fog
  scene.fog = new THREE.Fog(0x6da4ff, 165, 380);

  const camera = new THREE.PerspectiveCamera(75, window.innerWidth / window.innerHeight, 0.1, 1100);

  const ambient = new THREE.AmbientLight(0xffffff, 0.65);
  const sun = new THREE.DirectionalLight(0xffffff, 0.85);
  scene.add(ambient, sun, sun.target);

  const audio = new SoundEngine();
  const world = new VoxelWorld(scene);
  world.generateLocalContinents();

  const celestial = new CelestialDome(scene);
  const faunaMgr = new FaunaManager(scene, world);
  faunaMgr.seedLocalFauna();

  let ui = null;
  let player = null;
  let network = null;

  const weather = new WeatherSystem(scene, world, {
    onWeatherChange: (spec) => {
      ui?.announceMessage(`🌦 Weather: ${spec.label}`, 160);
    },
    onThunder: (dist) => {
      audio.playThunder(dist);
    },
  });

  const inventory = new PlayerInventory();
  const lighting = new LightingManager(scene);
  lighting.attachWorld(world);
  const polyblocks = new PolyblockManager(scene, world);
  let lightingEnabled = true;

  const crops = new CropManager(world, {
    onBlockChanged: (x, y, z, id) => {
      if (network?.connected) network.sendBlockChange(x, y, z, id);
    },
    onCropMature: (x, y, z) => {
      polyblocks.markAllDirty();
    },
  });

  const inventions = new InventionManager(world, {
    onNotice: (msg) => ui?.announceMessage(msg, 140),
    onBlockChanged: (x, y, z, id) => {
      if (network?.connected) network.sendBlockChange(x, y, z, id);
    },
    onInventoryChanged: () => ui?.buildHotbar(),
    onWeather: (key) => {
      if (network?.connected) network.sendSetWeather(key);
      else weather.setWeather(key, false);
    },
    onPulse: (x, y, z, color) => {
      lighting.addTemporary(x, y, z, color, 1.3, 1.0);
    },
  });

  const explorerMgr = new ExplorerManager(scene, world, {
    onExplorerChime: () => audio.playExplorerChime(),
    onNewUncreated: (blockDef) => {
      audio.playUncreatedFanfare();
      ui?.announceNewUncreated(blockDef);
    },
  });

  ui = new UIManager({
    onForgeUncreated: (payload, offlineCreateFn) => {
      audio.unlock();
      audio.playForgeHammer();
      if (network?.connected) {
        network.sendForgeUncreated(payload);
        return true;
      }
      const created = offlineCreateFn();
      if (created) {
        audio.playUncreatedFanfare();
      }
      return Boolean(created);
    },
  });

  network = new NetworkClient('ws://127.0.0.1:8080', world, scene, {
    getObserverPos: () => (player ? player.pos : { x: 48, z: 48 }),
    onStatusChange: (online) => ui.setConnectionStatus(online, network.playerId),
    onChemistrySync: (serverChemData, dynamicBlocks, dynamicReactions) => {
      loadChemistryData(serverChemData);
      for (const b of dynamicBlocks) {
        const rx = dynamicReactions.find((r) => r.product_a === b.key) || null;
        registerDiscoveredMatter(b, rx);
      }
      ui.buildHotbar();
      ui.renderInventory();
    },
    onNewBlockCreated: (blockDef, rxDef, forgedByMe) => {
      const reg = registerDiscoveredMatter(blockDef, rxDef);
      if (forgedByMe && player) {
        player.inventory.setSlot(player.selectedSlot, { kind: 'block', id: reg.id, count: 64 });
        ui.buildHotbar();
      }
      audio.playUncreatedFanfare();
      ui.announceNewUncreated(reg);
    },
    onReactions: (names) => {
      audio.playReaction();
      ui.announceReactions(names);
    },
    onWeatherSync: (weatherKey, silent) => {
      weather.setWeather(weatherKey, silent);
    },
    onPolyblockSync: (entries, full) => {
      if (full) {
        polyblocks.syncFromSnapshot(entries);
      } else {
        for (const [idx, lo, hi] of entries) {
          const bits = new Uint8Array(64);
          for (let i = 0; i < 32; i++) bits[i] = (lo >>> i) & 1;
          for (let i = 0; i < 32; i++) bits[32 + i] = (hi >>> i) & 1;
          world.polyblocks.set(idx, bits);
          polyblocks.dirty.add(idx);
        }
      }
    },
    onFaunaSync: (faunaList) => faunaMgr.syncFromServer(faunaList),
    onExplorersSync: (expList) => explorerMgr.syncFromServer(expList),
    onExplorerGift: (gift) => {
      if (player && gift.block_id) {
        player.inventory.addEntry('block', gift.block_id, 16);
        ui.buildHotbar();
      }
      audio.playExplorerChime();
      ui.announceMessage(`🧭 ${gift.explorer_name}: "${gift.speech}"`, 220);
    },
  });

  let crafting = null;
  let commands = null;
  let menu = null;

  const syncBlock = (x, y, z, blockId) => {
    if (network?.connected) network.sendBlockChange(x, y, z, blockId);
  };

  const advanceLocal = (x, y, z) => {
    if (network?.connected) return;
    const res = world.advanceCausalStepLocal(x, y, z, player.pos);
    faunaMgr.stepLocal(world.tau);
    if (res.createdMatters.length) {
      audio.playUncreatedFanfare();
      res.createdMatters.forEach((m) => ui.announceNewUncreated(m.block));
    } else if (res.triggered.length) {
      audio.playReaction();
      ui.announceReactions(res.triggered);
    }
  };

  const setWeatherSafe = (key, silent = false) => {
    if (network?.connected) network.sendSetWeather(key);
    else weather.setWeather(key, silent);
  };

  const consumeSelected = () => {
    if (inventory.gamemode === 'creative') return true;
    const ok = inventory.consumeSlot(player.selectedSlot, 1);
    ui.buildHotbar();
    return ok;
  };

  player = new PlayerController(
    camera,
    world,
    scene,
    {
      getItemDef: (id) => ITEM_DEFS[id] || null,
      onBreakBlock: (x, y, z) => {
        audio.unlock();
        const prevId = world.getBlock(x, y, z);
        if (prevId === 0) return;
        const prevDef = BLOCKS[prevId];
        if (prevDef?.key === 'invention_core') inventions.removeAt(x, y, z);
        const drops = crops.harvestAt(x, y, z);
        if (drops) {
          for (const drop of drops) inventory.addEntry(drop.kind, drop.id, drop.count);
          ui.announceMessage('Harvested crop');
          ui.buildHotbar();
        } else if (inventory.gamemode !== 'creative') {
          inventory.addEntry('block', prevId, 1);
          ui.buildHotbar();
        }
        const afterHarvest = world.getBlock(x, y, z);
        if (afterHarvest === 0 || !drops) world.setBlock(x, y, z, 0, player.pos);
        audio.playBlockBreak(prevDef);
        if (prevDef?.is_polyblock) polyblocks.removeAt(x, y, z);
        syncBlock(x, y, z, world.getBlock(x, y, z));
        if (drops) advanceLocal(x, y, z);
      },
      onPlaceBlock: (x, y, z, blockId) => {
        audio.unlock();
        if (!consumeSelected()) return;
        if (world.setBlock(x, y, z, blockId, player.pos)) {
          audio.playBlockPlace(BLOCKS[blockId]);
          syncBlock(x, y, z, blockId);
          advanceLocal(x, y, z);
          ui.buildHotbar();
        }
      },
      onPlacePolyblock: (x, y, z) => {
        audio.unlock();
        if (inventory.gamemode !== 'creative') {
          const entry = inventory.getSlot(player.selectedSlot);
          if (!entry || entry.kind !== 'block' || entry.id !== world.idOf('polyblock')) {
            ui.announceMessage('No polyblocks in hand');
            return;
          }
          inventory.consumeSlot(player.selectedSlot, 1);
        }
        polyblocks.placeFull(x, y, z);
        audio.playBlockPlace(BLOCKS_BY_KEY.polyblock);
        syncBlock(x, y, z, world.idOf('polyblock'));
        ui.buildHotbar();
      },
      onChisel: (target, add) => {
        audio.unlock();
        const ok = add ? polyblocks.assembleOnFace(target) : polyblocks.carve(target, false);
        if (ok) {
          audio.playBlockPlace(BLOCKS[target.blockId] || BLOCKS_BY_KEY.polyblock);
          const id = world.getBlock(target.x, target.y, target.z);
          syncBlock(target.x, target.y, target.z, id);
          if (network?.connected) network.sendPolyblockEdit(target.x, target.y, target.z);
        }
      },
      onChiselMode: (mode) => ui.announceMessage(`Chisel mode: ${mode.toUpperCase()} (LMB)`, 120),
      onPlant: (x, y, z, seedId) => {
        const def = ITEM_DEFS[seedId];
        if (!def?.crop_key) return;
        if (!consumeSelected()) {
          inventory.addEntry('item', seedId, 1);
          return;
        }
        if (crops.plant(x, y, z, def.crop_key)) {
          ui.announceMessage(`Planted ${def.crop_key.replace('_', ' ')}`);
        } else {
          inventory.addEntry('item', seedId, 1);
          ui.announceMessage('Seeds need tilled farmland');
        }
        ui.buildHotbar();
      },
      onTill: (x, y, z, blockId) => {
        const key = BLOCKS[blockId]?.key;
        if (key !== 'grass' && key !== 'dirt' && key !== 'barren_dirt') return;
        const target = world.idOf('farmland');
        if (world.setBlock(x, y, z, target)) {
          audio.playFootstep('dirt');
          syncBlock(x, y, z, target);
          ui.buildHotbar();
        }
      },
      onWater: (x, y, z) => {
        const changed = crops.hydrateArea(x, y, z, 3);
        audio.playSplash();
        if (changed > 0) ui.announceMessage('Watered farmland');
      },
      onPlaceInvention: (x, y, z) => {
        const entry = player.selectedEntry;
        if (!entry?.meta) return;
        const coreId = world.idOf('invention_core');
        if (!world.setBlock(x, y, z, coreId)) return;
        inventions.register(x, y, z, entry.meta);
        audio.playForgeHammer();
        syncBlock(x, y, z, coreId);
        if (inventory.gamemode !== 'creative') inventory.consumeSlot(player.selectedSlot, 1);
        ui.announceMessage(`Deployed ${entry.meta.name || 'invention'}`);
        ui.buildHotbar();
      },
      onConsume: (entry, slot) => {
        const def = ITEM_DEFS[entry.id];
        if (!def) return;
        if (def.weather_effect) setWeatherSafe(def.weather_effect, false);
        if (def.hunger) {
          player.speedMult = 1.35;
          player.jumpBoost = 1.2;
          setTimeout(() => {
            player.speedMult = 1;
            player.jumpBoost = 1;
          }, 9000);
        }
        if (inventory.gamemode !== 'creative') inventory.consumeSlot(slot, 1);
        audio.playExplorerChime();
        ui.announceMessage(`Consumed ${def.name}`);
        ui.buildHotbar();
      },
      onOpenStation: (stationId) => {
        audio.unlock();
        if (stationId === 'inventors_lab') {
          ui.setInventoryOpen(false);
          crafting.openStation(stationId);
        } else {
          ui.setInventoryOpen(false);
          crafting.openStation(stationId);
        }
      },
      onOpenChat: () => commands?.openChat(),
      onVoxelStep: (vx, vy, vz) => advanceLocal(vx, vy, vz),
      onCausalPulse: (vx, vy, vz) => {
        audio.unlock();
        audio.playCausalPulse();
        if (network.connected) network.sendCausalPulse(vx, vy, vz);
        else advanceLocal(vx, vy, vz);
      },
      onToggleInventory: () => {
        if (!menuOverlay.classList.contains('hidden')) return;
        ui.toggleInventory('all');
      },
      onToggleForge: () => {
        if (!menuOverlay.classList.contains('hidden')) return;
        audio.unlock();
        ui.toggleInventory('forge');
      },
      onCycleWeather: () => {
        audio.unlock();
        if (network.connected) network.sendCycleWeather();
        else weather.cycleWeather();
      },
      onInteractExplorer: () => {
        audio.unlock();
        if (network.connected) {
          network.sendInteractExplorer(player.pos);
        } else {
          const res = explorerMgr.interactWithNearest(player, player.pos);
          if (res) {
            inventory.addEntry('block', res.gift.block_id, 4);
            ui.buildHotbar();
            ui.announceMessage(
              `🧭 ${res.explorer.name} (${res.explorer.role}): "${res.explorer.speech}"`,
              220
            );
          } else {
            ui.announceMessage('No explorer within reach (get closer to greet!)', 120);
          }
        }
      },
      onToggleMute: () => {
        audio.unlock();
        const muted = audio.toggleMute();
        ui.announceMessage(muted ? '🔇 Audio Muted' : '🔊 Audio Enabled', 120);
      },
      onFootstep: (surfaceKey) => audio.playFootstep(surfaceKey),
      onJump: (inWater) => audio.playJump(inWater),
      onSplash: () => audio.playSplash(),
    },
    inventory
  );

  crafting = new CraftingSystem({
    player,
    onClose: () => document.body.requestPointerLock(),
    onNotice: (msg) => ui.announceMessage(msg, 160),
    onCraft: () => ui.buildHotbar(),
    onOpenForge: () => ui.toggleInventory('forge'),
    lab: new InventionLab({
      player,
      onNotice: (msg) => ui.announceMessage(msg, 160),
      onCraft: () => ui.buildHotbar(),
    }),
  });

  const spawn = world.findSafeSpawn(48, 48);
  player.setSpawn(spawn);
  explorerMgr.seedLocalExplorers(spawn);
  inventions.load();
  ui.attachPlayer(player);
  WORLD_SHADER_UNIFORMS.uObserverPos.value.copy(player.pos);
  world.updateChunksAround(player.pos, true);

  commands = new CommandSystem({
    onOpened: () => {
      player.keys.clear();
    },
    onClosed: () => {
      if (document.pointerLockElement !== document.body) document.body.requestPointerLock();
    },
    setWeather: (key) => setWeatherSafe(key, false),
    setTime: (tau) => {
      world.tau = tau;
    },
    give: (kind, id, count) => {
      inventory.addEntry(kind, id, count);
      ui.buildHotbar();
    },
    teleport: (x, y, z) => {
      player.pos.set(x, y, z);
      player.vel.set(0, 0, 0);
      player.referenceOrigin.copy(player.pos);
      world.updateChunksAround(player.pos, true);
    },
    setBlock: (x, y, z, id) => {
      if (world.setBlock(x, y, z, id, player.pos)) syncBlock(x, y, z, id);
    },
    fill: (nums, id) => {
      const [x1, y1, z1, x2, y2, z2] = nums;
      let done = 0;
      for (let y = Math.min(y1, y2); y <= Math.max(y1, y2) && done < 4096; y++) {
        for (let z = Math.min(z1, z2); z <= Math.max(z1, z2) && done < 4096; z++) {
          for (let x = Math.min(x1, x2); x <= Math.max(x1, x2) && done < 4096; x++) {
            if (world.setBlock(x, y, z, id, player.pos)) {
              syncBlock(world.wrapX(x), y, world.wrapZ(z), id);
              done++;
            }
          }
        }
      }
      return done;
    },
    setGamemode: (mode) => {
      inventory.gamemode = mode;
    },
    plantCrops: (key, radius) => {
      const cfg = CROPS_CONFIG[key];
      const stage = crops.stageBlockFor(key, 0);
      if (!cfg || !stage) return 0;
      let planted = 0;
      const px = Math.floor(player.pos.x);
      const pz = Math.floor(player.pos.z);
      const pb = Math.floor(player.pos.y);
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          if (Math.abs(dx) + Math.abs(dz) > radius) continue;
          const x = world.wrapX(px + dx);
          const z = world.wrapZ(pz + dz);
          for (let y = pb + 2; y >= pb - 3; y--) {
            const id = world.getBlock(x, y, z);
            if (id === world.idOf('grass') || id === world.idOf('farmland') || id === world.idOf('wet_farmland')) {
              if (world.getBlock(x, y + 1, z) === 0) {
                const farm = world.idOf('farmland');
                if (world.setBlock(x, y, z, farm)) {
                  syncBlock(x, y, z, farm);
                  if (crops.plant(x, y + 1, z, key)) planted++;
                }
              }
              break;
            }
            if (BLOCKS[id]?.solid) break;
          }
        }
      }
      return planted;
    },
    growCrops: (radius) => crops.growNear(Math.floor(player.pos.x), Math.floor(player.pos.y), Math.floor(player.pos.z), radius, 8),
    waterCrops: (radius) =>
      crops.hydrateArea(Math.floor(player.pos.x), Math.floor(player.pos.y), Math.floor(player.pos.z), radius),
    openStation: (id) => crafting.openStation(id),
    toggleLighting: () => {
      lightingEnabled = !lightingEnabled;
      return lightingEnabled;
    },
    setSpeed: (mult) => {
      player.speedMult = mult;
    },
    clearHotbar: () => {
      for (let i = 0; i < 9; i++) inventory.setSlot(i, null);
      ui.buildHotbar();
    },
    pause: () => {
      document.exitPointerLock?.();
      menu.showPause();
    },
  });

  menu = new MenuController({
    onSettingsChange: (settings) => {
      camera.fov = settings.fov;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, settings.renderScale));
      player.sensitivity = settings.sensitivity;
      audio.volume = settings.volume;
      lightingEnabled = settings.smoothLighting;
      weather.autoWeather = settings.autoWeather;
    },
    onStartSingleplayer: () => {
      network.enabled = false;
      menu.callbacks.onEnterWorld?.();
    },
    onEnterWorld: () => {
      audio.unlock();
      ui.setInventoryOpen(false);
      menu.hide();
    },
    onStartMultiplayer: (addr, done) => {
      network.enabled = true;
      network.url = addr;
      network.connect(done);
    },
    onResume: () => menu.hide(),
    onQuitToTitle: () => {
      try {
        localStorage.setItem('nobdouble_inventions', localStorage.getItem('nobdouble_inventions') || '[]');
      } catch {
        /* ignore */
      }
      location.reload();
    },
  });

  window.NOBD = {
    player,
    world,
    inventory,
    crops,
    inventions,
    polyblocks,
    lighting,
    weather,
    crafting,
    commands,
    menu,
    ui,
  };

  document.addEventListener('pointerlockchange', () => {
    const locked = document.pointerLockElement === document.body;
    const uiOpen = ui.inventoryOpen || crafting.open || commands.open || menu.view === 'settings';
    if (locked) {
      audio.unlock();
      menuOverlay.classList.add('hidden');
      hud.classList.remove('hidden');
      if (!ui.inventoryOpen) ui.setInventoryOpen(false);
    } else if (!uiOpen) {
      if (menu.inWorld) {
        menu.showPause();
      } else {
        menuOverlay.classList.remove('hidden');
        hud.classList.add('hidden');
      }
    }
  });

  window.addEventListener('resize', () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  let lastTime = performance.now();
  let frames = 0;
  let fpsTimer = lastTime;
  let currentFps = 60;
  let waterSimAccum = 0;
  let explorerSimAccum = 0;
  let lastSunHeight = 0.5;

  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.1, (now - lastTime) / 1000);
    lastTime = now;

    frames++;
    if (now - fpsTimer >= 500) {
      currentFps = Math.round((frames * 1000) / (now - fpsTimer));
      frames = 0;
      fpsTimer = now;
    }

    if (document.pointerLockElement === document.body) {
      const steppedVoxel = player.update(dt);
      network.sendMove(player.pos, player.yaw, player.pitch, now, steppedVoxel);
    }

    // Update GPU horizon curvature & water ripple uniforms
    WORLD_SHADER_UNIFORMS.uObserverPos.value.copy(player.pos);
    WORLD_SHADER_UNIFORMS.uTime.value = now * 0.001;

    // Offline real-time simulation for flowing water & autonomous explorers
    if (!network.connected) {
      waterSimAccum += dt;
      if (waterSimAccum >= 0.18) {
        waterSimAccum = 0;
        world.stepWaterFlow(player.pos, 160);
      }
      explorerSimAccum += dt;
      if (explorerSimAccum >= 0.25) {
        const eDt = explorerSimAccum;
        explorerSimAccum = 0;
        explorerMgr.stepLocal(eDt, player.pos, weather.currentKey);
      }
    }

    const weatherMod = weather.update(
      dt,
      player.pos,
      scene.fog,
      player.headInWater,
      !network.connected && weather.autoWeather !== false,
      lastSunHeight
    );
    const celState = celestial.update(
      player.pos,
      world.tau,
      sun,
      ambient,
      skyColor,
      scene.fog,
      weatherMod,
      dt
    );
    lastSunHeight = celState.sunHeight;

    faunaMgr.updateProjection(player.pos, dt);
    explorerMgr.updateProjection(player.pos, dt);

    if (!network.connected) crops.update(dt, player, weather.currentKey);
    inventions.update(dt, player, weather.currentKey, crops, lighting, world.tau);
    polyblocks.update(player, dt);
    lighting.update(player, dt, lightingEnabled);

    const fertility = world.getFertilityAt(player.pos.x, player.pos.z);
    audio.updateAmbience(dt, {
      weatherKey: weather.currentKey,
      headInWater: player.headInWater,
      inWater: player.inWater,
      nearWaterStrength: sampleWaterProximity(world, player.pos),
      altitude: player.pos.y,
      sunHeight: lastSunHeight,
      fertility,
    });

    ui.update(player, world, network, faunaMgr, explorerMgr, weather, audio, currentFps);
    renderer.render(scene, camera);
  }

  requestAnimationFrame(animate);
}

bootstrap();
