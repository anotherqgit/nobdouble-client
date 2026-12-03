import * as THREE from 'three';
import { BLOCKS, BLOCKS_BY_KEY, MATERIALS, getTileUV } from './blocks.js';

const FACES = [
  { dir: [1, 0, 0], shade: 0.84, corners: [[1, 0, 1], [1, 0, 0], [1, 1, 0], [1, 1, 1]] },
  { dir: [-1, 0, 0], shade: 0.84, corners: [[0, 0, 0], [0, 0, 1], [0, 1, 1], [0, 1, 0]] },
  { dir: [0, 1, 0], shade: 1.0, corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { dir: [0, -1, 0], shade: 0.62, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { dir: [0, 0, 1], shade: 0.92, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { dir: [0, 0, -1], shade: 0.92, corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

const cellIndex = (cx, cy, cz) => cx + cy * 4 + cz * 16;

export class PolyblockManager {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.meshes = new Map();
    this.dirty = new Set();
    this.buildTimer = 0;
    this.tileIndex = BLOCKS_BY_KEY.polyblock?.tileIndex ?? 0;
  }

  keyOf(x, y, z) {
    return this.world.index(x, y, z);
  }

  isPoly(x, y, z) {
    return this.world.isPolyblock(x, y, z);
  }

  getBits(x, y, z) {
    return this.world.getPolyblockBits(x, y, z);
  }

  placeFull(x, y, z) {
    const id = this.world.idOf('polyblock');
    if (this.world.getBlock(x, y, z) === id && this.getBits(x, y, z)) return;
    this.world.setBlock(x, y, z, id);
    const idx = this.keyOf(x, y, z);
    if (idx !== -1) this.world.polyblocks.set(idx, new Uint8Array(64).fill(1));
    this.markDirty(x, y, z);
  }

  removeAt(x, y, z) {
    const idx = this.keyOf(x, y, z);
    this.world.polyblocks.delete(idx);
    this.world.setBlock(x, y, z, 0);
    const mesh = this.meshes.get(idx);
    if (mesh) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
      this.meshes.delete(idx);
    }
  }

  subcellFromHit(target) {
    if (!target?.point) return null;
    const lx = Math.min(3, Math.max(0, Math.floor((target.point.x - target.x) * 4)));
    const ly = Math.min(3, Math.max(0, Math.floor((target.point.y - target.y) * 4)));
    const lz = Math.min(3, Math.max(0, Math.floor((target.point.z - target.z) * 4)));
    return [lx, ly, lz];
  }

  carve(target, add) {
    const { x, y, z } = target;
    if (!this.isPoly(x, y, z)) {
      if (!add) return false;
      this.placeFull(x, y, z);
      return true;
    }
    const cell = this.subcellFromHit(target);
    if (!cell) return false;
    const [lx, ly, lz] = cell;
    const idx = this.keyOf(x, y, z);
    const bits = this.world.polyblocks.get(idx);
    if (!bits) return false;
    const ci = cellIndex(lx, ly, lz);
    if (add) {
      bits[ci] = 1;
    } else {
      bits[ci] = 0;
      if (!bits.some((b) => b === 1)) {
        this.removeAt(x, y, z);
        return true;
      }
    }
    this.markDirty(x, y, z);
    return true;
  }

  assembleOnFace(target) {
    const { x, y, z, nx, ny, nz } = target;
    if (!this.isPoly(x, y, z)) return false;
    const cell = this.subcellFromHit(target);
    if (!cell) return false;
    let [lx, ly, lz] = cell;
    if (nx > 0) lx = 4;
    else if (nx < 0) lx = -1;
    else if (ny > 0) ly = 4;
    else if (ny < 0) ly = -1;
    else if (nz > 0) lz = 4;
    else if (nz < 0) lz = -1;

    if (lx >= 0 && lx <= 3 && ly >= 0 && ly <= 3 && lz >= 0 && lz <= 3) {
      const idx = this.keyOf(x, y, z);
      const bits = this.world.polyblocks.get(idx);
      if (!bits) return false;
      bits[cellIndex(lx, ly, lz)] = 1;
      this.markDirty(x, y, z);
      return true;
    }

    // Build outward into the adjacent empty block, aligned to the touched face.
    const ax = this.world.wrapX(x + (nx || 0));
    const ay = y + (ny || 0);
    const az = this.world.wrapZ(z + (nz || 0));
    if (ay < 1 || ay >= this.world.sizeY - 1) return false;
    if (this.world.getBlock(ax, ay, az) !== 0) return false;
    this.placeFull(ax, ay, az);
    const aIdx = this.keyOf(ax, ay, az);
    const bits = this.world.polyblocks.get(aIdx);
    if (!bits) return false;
    bits.fill(0);
    let nlx = lx < 0 ? 3 : lx > 3 ? 0 : lx;
    let nly = ly < 0 ? 3 : ly > 3 ? 0 : ly;
    let nlz = lz < 0 ? 3 : lz > 3 ? 0 : lz;
    if (nx < 0) nlx = 3;
    if (nx > 0) nlx = 0;
    if (ny < 0) nly = 3;
    if (ny > 0) nly = 0;
    if (nz < 0) nlz = 3;
    if (nz > 0) nlz = 0;
    bits[cellIndex(nlx, nly, nlz)] = 1;
    this.markDirty(ax, ay, az);
    return true;
  }

  markDirty(x, y, z) {
    const idx = this.keyOf(x, y, z);
    if (idx !== -1) this.dirty.add(idx);
  }

  markAllDirty() {
    for (const idx of this.world.polyblocks.keys()) this.dirty.add(idx);
  }

  update(player, seconds) {
    this.buildTimer += seconds;
    if (this.buildTimer < 0.25) return;
    this.buildTimer = 0;
    if (this.dirty.size > 0) {
      for (const idx of this.dirty) {
        this.rebuild(idx);
      }
      this.dirty.clear();
    }

    for (const [idx, mesh] of this.meshes.entries()) {
      const [x, y, z] = this.world.unpackIndex(idx);
      const dx = this.world.shortestDelta(x, player.pos.x, this.world.sizeX);
      const dz = this.world.shortestDelta(z, player.pos.z, this.world.sizeZ);
      const d2 = dx * dx + dz * dz;
      if (d2 > 96 * 96) {
        this.scene.remove(mesh);
        mesh.geometry.dispose();
        this.meshes.delete(idx);
      }
    }

    let added = 0;
    for (const idx of this.world.polyblocks.keys()) {
      if (this.meshes.has(idx)) continue;
      const [x, y, z] = this.world.unpackIndex(idx);
      const dx = this.world.shortestDelta(x, player.pos.x, this.world.sizeX);
      const dz = this.world.shortestDelta(z, player.pos.z, this.world.sizeZ);
      if (dx * dx + dz * dz > 80 * 80) continue;
      this.rebuild(idx);
      added++;
      if (added >= 40) break;
    }
  }

  rebuild(idx) {
    const old = this.meshes.get(idx);
    if (old) {
      this.scene.remove(old);
      old.geometry.dispose();
      this.meshes.delete(idx);
    }
    const bits = this.world.polyblocks.get(idx);
    if (!bits) return;
    const [x, y, z] = this.world.unpackIndex(idx);
    const geo = this.buildGeometry(x, y, z, bits);
    if (!geo) return;
    const mesh = new THREE.Mesh(geo, MATERIALS[0]);
    mesh.frustumCulled = true;
    this.scene.add(mesh);
    this.meshes.set(idx, mesh);
  }

  buildGeometry(x, y, z, bits) {
    const positions = [];
    const normals = [];
    const colors = [];
    const uvs = [];
    const indices = [];
    const tileIdx = this.world.getBlock(x, y, z);
    const [u0, v0, u1, v1] = getTileUV(BLOCKS_BY_KEY.polyblock?.tileIndex ?? 0);
    void tileIdx;

    for (let cy = 0; cy < 4; cy++) {
      for (let cz = 0; cz < 4; cz++) {
        for (let cx = 0; cx < 4; cx++) {
          const ci = cellIndex(cx, cy, cz);
          if (!bits[ci]) continue;
          const minX = x + cx * 0.25;
          const minY = y + cy * 0.25;
          const minZ = z + cz * 0.25;

          for (const face of FACES) {
            const [dx, dy, dz] = face.dir;
            const ncx = cx + dx;
            const ncy = cy + dy;
            const ncz = cz + dz;
            if (ncx >= 0 && ncx < 4 && ncy >= 0 && ncy < 4 && ncz >= 0 && ncz < 4) {
              if (bits[cellIndex(ncx, ncy, ncz)]) continue;
            } else {
              const nb = this.world.getBlock(x + dx, y + dy, z + dz);
              const nbDef = BLOCKS[nb];
              if (nbDef && nbDef.solid && !nbDef.transparent && !nbDef.cross_plant) continue;
            }

            const start = positions.length / 3;
            for (let i = 0; i < 4; i++) {
              const c = face.corners[i];
              positions.push(minX + c[0] * 0.25, minY + c[1] * 0.25, minZ + c[2] * 0.25);
              normals.push(dx, dy, dz);
              colors.push(face.shade, face.shade, face.shade);
            }
            uvs.push(u0, v0, u1, v0, u1, v1, u0, v1);
            indices.push(start, start + 1, start + 2, start, start + 2, start + 3);
          }
        }
      }
    }

    if (positions.length === 0) return null;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    geo.computeBoundingSphere();
    geo.boundingSphere.radius += 1;
    return geo;
  }

  syncFromSnapshot(entries) {
    for (const mesh of this.meshes.values()) {
      this.scene.remove(mesh);
      mesh.geometry.dispose();
    }
    this.meshes.clear();
    this.dirty.clear();
    this.world.polyblocks.clear();
    for (const [idx, lo, hi] of entries) {
      const bits = new Uint8Array(64);
      const loBig = BigInt(lo >>> 0);
      const hiBig = BigInt(hi >>> 0);
      for (let i = 0; i < 32; i++) bits[i] = Number((loBig >> BigInt(i)) & 1n);
      for (let i = 0; i < 32; i++) bits[32 + i] = Number((hiBig >> BigInt(i)) & 1n);
      this.world.polyblocks.set(idx, bits);
    }
    this.markAllDirty();
  }

  bitsToPair(bits) {
    let lo = 0n;
    let hi = 0n;
    for (let i = 0; i < 32; i++) if (bits[i]) lo |= 1n << BigInt(i);
    for (let i = 0; i < 32; i++) if (bits[32 + i]) hi |= 1n << BigInt(i);
    return [Number(lo), Number(hi)];
  }
}
