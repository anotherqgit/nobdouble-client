import * as THREE from 'three';
import { BLOCKS, HOTBAR_BLOCKS } from './blocks.js';

export class PlayerController {
  constructor(camera, world, scene, callbacks, inventory) {
    this.camera = camera;
    this.world = world;
    this.callbacks = callbacks;
    this.inventory = inventory;

    this.pos = new THREE.Vector3(48.5, 18, 48.5);
    this.referenceOrigin = this.pos.clone();
    this.vel = new THREE.Vector3(0, 0, 0);
    this.yaw = 0;
    this.pitch = 0;
    this.onGround = false;
    this.inWater = false;
    this.headInWater = false;
    this.wasInWater = false;
    this.localMetric = 1.0;
    this.stepDist = 0;

    this.lastVoxel = {
      x: Math.floor(this.pos.x),
      y: Math.floor(this.pos.y),
      z: Math.floor(this.pos.z),
    };

    this.radius = 0.3;
    this.height = 1.75;
    this.eyeHeight = 1.62;

    this.keys = new Set();
    this.selectedSlot = 0;
    this.targetBlock = null;
    this.chiselMode = 'carve';

    const boxGeo = new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006));
    const boxMat = new THREE.LineBasicMaterial({ color: 0x000000 });
    this.highlightMesh = new THREE.LineSegments(boxGeo, boxMat);
    this.highlightMesh.visible = false;
    scene.add(this.highlightMesh);

    this.bindInputs();
  }

  get selectedEntry() {
    return this.inventory?.getSlot(this.selectedSlot) || null;
  }

  get selectedDef() {
    const entry = this.selectedEntry;
    if (!entry) return null;
    if (entry.kind === 'block') return BLOCKS[entry.id] || null;
    if (entry.kind === 'item' || entry.kind === 'invention') return this.callbacks.getItemDef?.(entry.id) || null;
    return null;
  }

  get selectedBlockId() {
    const entry = this.selectedEntry;
    return entry?.kind === 'block' ? entry.id : 0;
  }

  get selectedToolType() {
    const entry = this.selectedEntry;
    if (entry?.kind !== 'item') return null;
    return this.callbacks.getItemDef?.(entry.id)?.tool_type || null;
  }

  get relativeCoords() {
    return {
      dx: this.pos.x - this.referenceOrigin.x,
      dy: this.pos.y - this.referenceOrigin.y,
      dz: this.pos.z - this.referenceOrigin.z,
    };
  }

  setSpawn(spawn) {
    this.pos.set(spawn.x, spawn.y, spawn.z);
    this.referenceOrigin.copy(this.pos);
    this.lastVoxel = {
      x: Math.floor(this.pos.x),
      y: Math.floor(this.pos.y),
      z: Math.floor(this.pos.z),
    };
  }

  resetReferenceFrame() {
    this.referenceOrigin.copy(this.pos);
  }

  bindInputs() {
    window.addEventListener('keydown', (e) => {
      if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT') return;
      this.keys.add(e.code);

      if (e.code.startsWith('Digit')) {
        const num = parseInt(e.code.replace('Digit', ''), 10) - 1;
        if (num >= 0 && num < 9) {
          this.selectedSlot = num;
        }
      }

      if (e.code === 'KeyB' && this.selectedToolType === 'chisel') {
        this.chiselMode = this.chiselMode === 'carve' ? 'assemble' : 'carve';
        this.callbacks.onChiselMode?.(this.chiselMode);
      }

      if (e.code === 'Slash' && document.pointerLockElement === document.body) {
        e.preventDefault();
        this.callbacks.onOpenChat?.();
        return;
      }

      if (e.code === 'KeyC' || e.code === 'KeyI') {
        e.preventDefault();
        this.callbacks.onToggleInventory?.();
        return;
      }

      if (e.code === 'KeyG') {
        e.preventDefault();
        this.callbacks.onToggleForge?.();
        return;
      }

      if (e.code === 'KeyM') {
        this.callbacks.onToggleMute?.();
        return;
      }

      if (document.pointerLockElement === document.body) {
        if (e.code === 'KeyE') {
          this.callbacks.onCausalPulse?.(
            this.world.wrapX(this.pos.x),
            Math.max(1, Math.floor(this.pos.y)),
            this.world.wrapZ(this.pos.z)
          );
        } else if (e.code === 'KeyR') {
          this.resetReferenceFrame();
        } else if (e.code === 'KeyV') {
          this.callbacks.onCycleWeather?.();
        } else if (e.code === 'KeyF') {
          const targetDef = this.targetBlock ? BLOCKS[this.targetBlock.blockId] : null;
          if (targetDef?.workstation) {
            this.callbacks.onOpenStation?.(targetDef.workstation);
          } else if (targetDef?.key === 'astral_forge') {
            this.callbacks.onToggleForge?.();
          } else {
            this.callbacks.onInteractExplorer?.();
          }
        }
      }
    });

    window.addEventListener('keyup', (e) => this.keys.delete(e.code));

    window.addEventListener('wheel', (e) => {
      if (document.pointerLockElement !== document.body) return;
      const dir = Math.sign(e.deltaY);
      this.selectedSlot = (this.selectedSlot + dir + 9) % 9;
    });

    window.addEventListener('mousemove', (e) => {
      if (document.pointerLockElement !== document.body) return;
      this.yaw -= e.movementX * 0.0022 * (this.sensitivity || 1);
      this.pitch -= e.movementY * 0.0022 * (this.sensitivity || 1);
      this.pitch = Math.max(-Math.PI / 2 + 0.01, Math.min(Math.PI / 2 - 0.01, this.pitch));
    });

    window.addEventListener('mousedown', (e) => {
      if (document.pointerLockElement !== document.body || !this.targetBlock) return;
      const { x, y, z, nx, ny, nz, blockId } = this.targetBlock;
      const tool = this.selectedToolType;
      const entry = this.selectedEntry;
      const heldDef = entry?.kind === 'block' ? BLOCKS[entry.id] : null;

      if (e.button === 0) {
        if (tool === 'chisel' && BLOCKS[blockId]?.is_polyblock) {
          this.callbacks.onChisel?.(this.targetBlock, this.chiselMode === 'assemble');
          return;
        }
        this.callbacks.onBreakBlock?.(this.world.wrapX(x), y, this.world.wrapZ(z), blockId);
        return;
      }

      if (e.button !== 2) return;

      const px = this.world.wrapX(x + nx);
      const py = y + ny;
      const pz = this.world.wrapZ(z + nz);

      if (tool === 'chisel') {
        if (BLOCKS[blockId]?.is_polyblock) {
          this.callbacks.onChisel?.(this.targetBlock, true);
        } else if (this.world.getBlock(px, py, pz) === 0) {
          this.callbacks.onPlacePolyblock?.(px, py, pz);
        }
        return;
      }

      if (entry?.kind === 'seed') {
        this.callbacks.onPlant?.(this.world.wrapX(x), y + 1, this.world.wrapZ(z), entry.id);
        return;
      }
      if (tool === 'hoe') {
        this.callbacks.onTill?.(x, y, z, blockId);
        return;
      }
      if (tool === 'watering_can') {
        this.callbacks.onWater?.(x, y, z);
        return;
      }
      if (entry?.kind === 'invention') {
        if (!this.intersectsPlayer(px, py, pz)) this.callbacks.onPlaceInvention?.(px, py, pz);
        return;
      }
      if (entry?.kind === 'item' && ['fruit', 'consumable'].includes(this.callbacks.getItemDef?.(entry.id)?.kind)) {
        this.callbacks.onConsume?.(entry, this.selectedSlot);
        return;
      }
      if (heldDef?.is_polyblock) {
        if (!this.intersectsPlayer(px, py, pz)) this.callbacks.onPlacePolyblock?.(px, py, pz);
        return;
      }
      if (heldDef && !heldDef.workstation) {
        if (!this.intersectsPlayer(px, py, pz)) {
          this.callbacks.onPlaceBlock?.(px, py, pz, heldDef.id);
        }
        return;
      }
      const targetDef = BLOCKS[blockId];
      if (targetDef?.workstation) {
        this.callbacks.onOpenStation?.(targetDef.workstation);
        return;
      }
      this.callbacks.onInteractExplorer?.();
    });

    window.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  intersectsPlayer(bx, by, bz) {
    const def = BLOCKS[this.selectedBlockId];
    if (!def?.solid) return false;
    return (
      bx + 1 > this.pos.x - this.radius &&
      bx < this.pos.x + this.radius &&
      by + 1 > this.pos.y &&
      by < this.pos.y + this.height &&
      bz + 1 > this.pos.z - this.radius &&
      bz < this.pos.z + this.radius
    );
  }

  collidesAt(x, y, z) {
    const minX = Math.floor(x - this.radius);
    const maxX = Math.floor(x + this.radius);
    const minY = Math.floor(y);
    const maxY = Math.floor(y + this.height);
    const minZ = Math.floor(z - this.radius);
    const maxZ = Math.floor(z + this.radius);

    for (let ix = minX; ix <= maxX; ix++) {
      for (let iy = minY; iy <= maxY; iy++) {
        for (let iz = minZ; iz <= maxZ; iz++) {
          if (this.world.isSolid(ix, iy, iz)) return true;
        }
      }
    }
    return false;
  }

  update(dt) {
    const clampedDt = Math.min(dt, 0.05);

    this.inWater = this.world.isFluid(this.pos.x, this.pos.y + 0.4, this.pos.z);
    this.headInWater = this.world.isFluid(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    document.getElementById('underwater-tint')?.classList.toggle('hidden', !this.headInWater);

    if (this.inWater && !this.wasInWater && this.vel.y < -2.0) {
      this.callbacks.onSplash?.();
    }
    this.wasInWater = this.inWater;

    this.localMetric = this.world.getLocalMetric(this.pos.x, this.pos.y, this.pos.z);
    const baseSpeed = (this.inWater ? 3.8 : 5.6) * this.localMetric * (this.speedMult || 1);

    const forward = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    const right = new THREE.Vector3(Math.cos(this.yaw), 0, -Math.sin(this.yaw));
    const move = new THREE.Vector3();

    if (this.keys.has('KeyW')) move.add(forward);
    if (this.keys.has('KeyS')) move.sub(forward);
    if (this.keys.has('KeyD')) move.add(right);
    if (this.keys.has('KeyA')) move.sub(right);
    if (move.lengthSq() > 0) move.normalize().multiplyScalar(baseSpeed);

    // Apply flowing water current push
    if (this.inWater) {
      const flow = this.world.getFluidFlowVector(
        Math.floor(this.pos.x),
        Math.floor(this.pos.y + 0.4),
        Math.floor(this.pos.z)
      );
      move.x += flow.vx * 1.15;
      move.z += flow.vz * 1.15;
    }

    this.vel.x = move.x;
    this.vel.z = move.z;

    if (this.inWater) {
      if (this.keys.has('Space')) {
        this.vel.y = 4.6;
      } else {
        this.vel.y = Math.max(-2.4, this.vel.y - 7.5 * clampedDt);
      }
    } else {
      if (this.keys.has('Space') && this.onGround) {
        this.vel.y = 8.4 * (this.jumpBoost || 1);
        this.onGround = false;
        this.callbacks.onJump?.(false);
      }
      this.vel.y -= 24.0 * clampedDt;
    }

    const oldX = this.pos.x;
    const oldZ = this.pos.z;

    const nextX = this.pos.x + this.vel.x * clampedDt;
    if (!this.collidesAt(nextX, this.pos.y, this.pos.z)) this.pos.x = nextX;

    const nextZ = this.pos.z + this.vel.z * clampedDt;
    if (!this.collidesAt(this.pos.x, this.pos.y, nextZ)) this.pos.z = nextZ;

    const nextY = this.pos.y + this.vel.y * clampedDt;
    if (!this.collidesAt(this.pos.x, nextY, this.pos.z)) {
      this.pos.y = nextY;
      this.onGround = false;
    } else {
      if (this.vel.y < -3.5) {
        const belowId = this.world.getBlock(this.pos.x, Math.floor(this.pos.y - 0.2), this.pos.z);
        this.callbacks.onFootstep?.(BLOCKS[belowId]?.key || 'cobblestone');
      }
      if (this.vel.y < 0) this.onGround = true;
      this.vel.y = 0;
    }

    // Footstep cadence
    const horizDist = Math.hypot(this.pos.x - oldX, this.pos.z - oldZ);
    if ((this.onGround || this.inWater) && horizDist > 0.001) {
      this.stepDist += horizDist;
      if (this.stepDist >= 1.85) {
        this.stepDist = 0;
        if (this.inWater) {
          this.callbacks.onFootstep?.('water');
        } else {
          const groundId = this.world.getBlock(this.pos.x, Math.floor(this.pos.y - 0.15), this.pos.z);
          this.callbacks.onFootstep?.(BLOCKS[groundId]?.key || 'grass');
        }
      }
    }

    if (this.pos.y < -10) {
      this.pos.set(this.pos.x, 24, this.pos.z);
      this.vel.set(0, 0, 0);
    }

    this.world.updateChunksAround(this.pos, false);

    const vx = Math.floor(this.pos.x);
    const vy = Math.floor(this.pos.y);
    const vz = Math.floor(this.pos.z);
    let steppedVoxel = false;
    if (vx !== this.lastVoxel.x || vy !== this.lastVoxel.y || vz !== this.lastVoxel.z) {
      this.lastVoxel = { x: vx, y: vy, z: vz };
      steppedVoxel = true;
      this.callbacks.onVoxelStep(this.world.wrapX(vx), Math.max(1, vy), this.world.wrapZ(vz));
    }

    this.camera.position.set(this.pos.x, this.pos.y + this.eyeHeight, this.pos.z);
    this.camera.rotation.order = 'YXZ';
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;

    this.updateRaycastDDA();
    return steppedVoxel;
  }

  /**
   * Exact 3D DDA voxel traversal with single-axis face normals & non-Euclidean curvature compensation
   */
  updateRaycastDDA() {
    const dir = new THREE.Vector3(0, 0, -1).applyEuler(this.camera.rotation).normalize();
    const ox = this.camera.position.x;
    const oy = this.camera.position.y;
    const oz = this.camera.position.z;

    let x = Math.floor(ox);
    let y = Math.floor(oy);
    let z = Math.floor(oz);

    const stepX = dir.x >= 0 ? 1 : -1;
    const stepY = dir.y >= 0 ? 1 : -1;
    const stepZ = dir.z >= 0 ? 1 : -1;

    const tDeltaX = dir.x === 0 ? 1e30 : Math.abs(1 / dir.x);
    const tDeltaY = dir.y === 0 ? 1e30 : Math.abs(1 / dir.y);
    const tDeltaZ = dir.z === 0 ? 1e30 : Math.abs(1 / dir.z);

    let tMaxX = dir.x === 0 ? 1e30 : (dir.x > 0 ? x + 1 - ox : ox - x) * tDeltaX;
    let tMaxY = dir.y === 0 ? 1e30 : (dir.y > 0 ? y + 1 - oy : oy - y) * tDeltaY;
    let tMaxZ = dir.z === 0 ? 1e30 : (dir.z > 0 ? z + 1 - oz : oz - z) * tDeltaZ;

    let nx = 0, ny = 0, nz = 0;
    const maxDist = 6.5;
    let dist = 0;

    this.targetBlock = null;
    this.highlightMesh.visible = false;

    for (let i = 0; i < 32 && dist <= maxDist; i++) {
      const relDx = x + 0.5 - this.pos.x;
      const relDz = z + 0.5 - this.pos.z;
      const uncurvedY = Math.floor(y + 0.5 + this.world.horizonCurvature * (relDx * relDx + relDz * relDz));

      const blockId = this.world.getBlock(x, uncurvedY, z);
      const def = BLOCKS[blockId];
      if (blockId !== 0 && !def?.fluid) {
        const hitX = ox + dir.x * dist;
        const hitY = oy + dir.y * dist;
        const hitZ = oz + dir.z * dist;
        this.targetBlock = {
          x,
          y: uncurvedY,
          z,
          blockId,
          nx,
          ny,
          nz,
          point: { x: uncurvedY === y ? hitX : hitX, y: hitY, z: hitZ },
        };
        const displayY = this.world.applyCurvature(uncurvedY + 0.5, relDx, relDz);
        this.highlightMesh.position.set(x + 0.5, displayY, z + 0.5);
        this.highlightMesh.visible = true;
        return;
      }

      if (tMaxX < tMaxY) {
        if (tMaxX < tMaxZ) {
          dist = tMaxX;
          x += stepX;
          tMaxX += tDeltaX;
          nx = -stepX; ny = 0; nz = 0;
        } else {
          dist = tMaxZ;
          z += stepZ;
          tMaxZ += tDeltaZ;
          nx = 0; ny = 0; nz = -stepZ;
        }
      } else if (tMaxY < tMaxZ) {
        dist = tMaxY;
        y += stepY;
        tMaxY += tDeltaY;
        nx = 0; ny = -stepY; nz = 0;
      } else {
        dist = tMaxZ;
        z += stepZ;
        tMaxZ += tDeltaZ;
        nx = 0; ny = 0; nz = -stepZ;
      }
    }
  }
}
