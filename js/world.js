import * as THREE from 'three';
import {
  BLOCKS,
  BLOCKS_BY_KEY,
  MATERIALS,
  REACTIONS,
  WORLD_SHADER_UNIFORMS,
  getBlockRenderPass,
  getBlockTileIndex,
  getTileUV,
  synthesizeUncreatedLocal,
} from './blocks.js';

const FACES = [
  { dir: [1, 0, 0], type: 'side', shade: 0.84, corners: [[1,0,1],[1,0,0],[1,1,0],[1,1,1]], topCorners: [false, false, true, true] },
  { dir: [-1, 0, 0], type: 'side', shade: 0.84, corners: [[0,0,0],[0,0,1],[0,1,1],[0,1,0]], topCorners: [false, false, true, true] },
  { dir: [0, 1, 0], type: 'top', shade: 1.0, corners: [[0,1,1],[1,1,1],[1,1,0],[0,1,0]], topCorners: [true, true, true, true] },
  { dir: [0, -1, 0], type: 'bottom', shade: 0.62, corners: [[0,0,0],[1,0,0],[1,0,1],[0,0,1]], topCorners: [false, false, false, false] },
  { dir: [0, 0, 1], type: 'side', shade: 0.92, corners: [[0,0,1],[1,0,1],[1,1,1],[0,1,1]], topCorners: [false, false, true, true] },
  { dir: [0, 0, -1], type: 'side', shade: 0.92, corners: [[1,0,0],[0,0,0],[0,1,0],[1,1,0]], topCorners: [false, false, true, true] },
];

export const CHUNK_SIZE = 32;
export const VIEW_CHUNK_RADIUS = 12; // ~384 blocks radius = 7x original 54-block view range

export class VoxelWorld {
  constructor(scene) {
    this.scene = scene;
    // 352 x 352 = 123,904 columns (11 x 11 canonical 32x32 chunks)
    this.sizeX = 352;
    this.sizeY = 32;
    this.sizeZ = 352;
    this.seaLevel = 11;
    this.tau = 0;
    this.blocks = new Uint8Array(this.sizeX * this.sizeY * this.sizeZ);
    this.fluidLevels = new Uint8Array(this.sizeX * this.sizeY * this.sizeZ);

    this.canonicalGeos = new Map(); // "tcx,tcz" -> BufferGeometry
    this.chunkSlots = new Map();    // "cx,cz" -> { mesh, tkey }
    this.dirtyChunks = new Set();   // "tcx,tcz"
    this.activeWater = new Set();   // packed index
    this.polyblocks = new Map();    // packed index -> Uint8Array(64) occupancy
    this.crops = new Map();         // packed index -> crop growth state
    this.horizonCurvature = WORLD_SHADER_UNIFORMS.uCurvature.value;
    this.lastObserverSlot = { cx: 999999, cz: 999999 };
  }

  get numChunksX() {
    return Math.ceil(this.sizeX / CHUNK_SIZE);
  }

  get numChunksZ() {
    return Math.ceil(this.sizeZ / CHUNK_SIZE);
  }

  idOf(key) {
    return BLOCKS_BY_KEY[key]?.id ?? 0;
  }

  wrapX(x) {
    return ((Math.floor(x) % this.sizeX) + this.sizeX) % this.sizeX;
  }

  wrapZ(z) {
    return ((Math.floor(z) % this.sizeZ) + this.sizeZ) % this.sizeZ;
  }

  wrapChunkX(cx) {
    const n = this.numChunksX;
    return ((cx % n) + n) % n;
  }

  wrapChunkZ(cz) {
    const n = this.numChunksZ;
    return ((cz % n) + n) % n;
  }

  shortestDelta(target, origin, size) {
    let d = (target - origin) % size;
    if (d > size / 2) d -= size;
    if (d < -size / 2) d += size;
    return d;
  }

  applyCurvature(y, dx, dz) {
    return y - this.horizonCurvature * (dx * dx + dz * dz);
  }

  getFertilityAt(x, z) {
    const tau2Pi = Math.PI * 2;
    const u = (this.wrapX(x) / this.sizeX) * tau2Pi;
    const v = (this.wrapZ(z) / this.sizeZ) * tau2Pi;
    return Math.cos(u - v) * 1.3 + Math.sin(2 * u + v) * 1.1 + Math.cos(3 * v) * 0.6;
  }

  generateLocalContinents() {
    const idGrass = this.idOf('grass');
    const idDirt = this.idOf('dirt');
    const idBarrenDirt = this.idOf('barren_dirt');
    const idAridStone = this.idOf('arid_stone');
    const idCobble = this.idOf('cobblestone');
    const idBedrock = this.idOf('bedrock');
    const idWater = this.idOf('water');
    const idSand = this.idOf('sand');
    const idLodestone = this.idOf('lodestone');
    const idRepulsor = this.idOf('repulsor');
    const idCoal = this.idOf('coal_ore');
    const idIron = this.idOf('iron_ore');
    const idCopper = this.idOf('copper_ore');
    const idSulfur = this.idOf('sulfur_ore');
    const idQuartz = this.idOf('quartz_ore');
    const idNitre = this.idOf('nitre_ore');

    const idTallGrass = this.idOf('tall_grass');
    const idDandelion = this.idOf('dandelion');
    const idRose = this.idOf('crimson_rose');
    const idAzure = this.idOf('azure_flower');
    const idFern = this.idOf('emerald_fern');
    const idBerry = this.idOf('berry_bush');
    const idDeadShrub = this.idOf('dead_shrub');

    this.blocks.fill(0);
    this.fluidLevels.fill(0);
    this.activeWater.clear();

    const tau2Pi = Math.PI * 2;
    for (let x = 0; x < this.sizeX; x++) {
      for (let z = 0; z < this.sizeZ; z++) {
        const u = (x / this.sizeX) * tau2Pi;
        const v = (z / this.sizeZ) * tau2Pi;

        const continent =
          Math.sin(2 * u) * 4.6 +
          Math.cos(2 * v) * 4.6 +
          Math.sin(u + v) * 3.1 +
          Math.cos(3 * u - 2 * v) * 1.8;
        const detail = Math.cos(5 * u) * 1.4 + Math.sin(5 * v) * 1.4;
        const h = Math.min(this.sizeY - 7, Math.max(3, Math.round(this.seaLevel + 0.8 + continent + detail)));

        const fertility = Math.cos(u - v) * 1.3 + Math.sin(2 * u + v) * 1.1 + Math.cos(3 * v) * 0.6;
        const isFruitful = fertility > -0.15;

        for (let y = 0; y <= h; y++) {
          let id = idGrass;
          if (y === 0) id = idBedrock;
          else if (h <= this.seaLevel + 1 && y >= h - 1) {
            id = y === h && (x * 17 + z * 31) % 29 === 0 ? idNitre : idSand;
          } else if (y < h - 2) {
            const hash = Math.abs((x * 73856093) ^ (y * 19349663) ^ (z * 83492791)) % 100;
            if (y <= 4 && hash < 11) id = idQuartz;
            else if (y <= 7 && hash >= 11 && hash < 21) id = idSulfur;
            else if (y >= 5 && y <= 16 && hash >= 21 && hash < 35) id = idIron;
            else if (y >= 7 && hash >= 35 && hash < 49) id = idCoal;
            else if (hash >= 49 && hash < 60) id = idCopper;
            else if (h >= 17 && y === h - 3 && (x * 13 + z * 29) % 41 === 0) id = idLodestone;
            else if (h >= 17 && y === h - 3 && (x * 19 + z * 23) % 47 === 0) id = idRepulsor;
            else if (!isFruitful && y >= h - 5) id = idAridStone;
            else id = idCobble;
          } else if (y < h) {
            id = isFruitful ? idDirt : idBarrenDirt;
          } else {
            id = isFruitful ? idGrass : (x * 11 + z * 19) % 5 === 0 ? idAridStone : idBarrenDirt;
          }
          this.setBlockRaw(x, y, z, id);
        }

        if (h < this.seaLevel) {
          for (let y = h + 1; y <= this.seaLevel; y++) {
            this.setBlockRaw(x, y, z, idWater, 8);
          }
        } else if (h > this.seaLevel + 1 && h < this.sizeY - 7) {
          const floraHash = Math.abs((x * 48611) ^ (z * 95791)) % 100;
          if (isFruitful) {
            // Seed natural mountain springs that flow down hills into waterfalls & streams
            if (h >= this.seaLevel + 5 && (x * 73 + z * 37) % 1997 === 0) {
              this.setBlockRaw(x, h, z, idWater, 8);
              this.enqueueWaterNeighborhood(x, h, z);
            } else if ((x * 31 + z * 17) % 53 === 0) {
              this.spawnTreeLocal(x, h + 1, z);
            } else if (floraHash < 24) this.setBlockRaw(x, h + 1, z, idTallGrass);
            else if (floraHash < 31) this.setBlockRaw(x, h + 1, z, idDandelion);
            else if (floraHash < 37) this.setBlockRaw(x, h + 1, z, idRose);
            else if (floraHash < 43) this.setBlockRaw(x, h + 1, z, idAzure);
            else if (floraHash < 50) this.setBlockRaw(x, h + 1, z, idFern);
            else if (floraHash < 54) this.setBlockRaw(x, h + 1, z, idBerry);
          } else if (floraHash < 8) {
            this.setBlockRaw(x, h + 1, z, idDeadShrub);
          }
        }
      }
    }
  }

  spawnTreeLocal(cx, baseY, cz) {
    const idLog = this.idOf('oak_log');
    const idLeaves = this.idOf('leaves');
    for (let dy = 0; dy < 4; dy++) this.setBlockRaw(cx, baseY + dy, cz, idLog);
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let ly = baseY + 2; ly <= baseY + 4; ly++) {
          if (dx === 0 && dz === 0 && ly < baseY + 4) continue;
          if (Math.abs(dx) + Math.abs(dz) <= 3 && this.getBlock(cx + dx, ly, cz + dz) === 0) {
            this.setBlockRaw(cx + dx, ly, cz + dz, idLeaves);
          }
        }
      }
    }
  }

  findSafeSpawn(prefX = 48, prefZ = 48) {
    for (let r = 0; r < 64; r++) {
      const sx = prefX + r;
      const sz = prefZ + r;
      for (let y = this.sizeY - 3; y >= this.seaLevel + 1; y--) {
        if (this.isSolid(sx, y, sz) && !this.isSolid(sx, y + 1, sz) && !this.isSolid(sx, y + 2, sz)) {
          return { x: sx + 0.5, y: y + 1.1, z: sz + 0.5 };
        }
      }
    }
    return { x: prefX + 0.5, y: 20, z: prefZ + 0.5 };
  }

  loadRleSnapshot(sizeX, sizeY, sizeZ, seaLevel, tau, rleBlocks, observerPos, fluidLevelsRle = null) {
    this.sizeX = sizeX;
    this.sizeY = sizeY;
    this.sizeZ = sizeZ;
    this.seaLevel = seaLevel;
    this.tau = tau;
    this.blocks = new Uint8Array(sizeX * sizeY * sizeZ);
    this.fluidLevels = new Uint8Array(sizeX * sizeY * sizeZ);
    this.activeWater.clear();
    this.polyblocks.clear();
    this.crops.clear();

    let cursor = 0;
    for (const [blockId, count] of rleBlocks) {
      this.blocks.fill(blockId, cursor, cursor + count);
      cursor += count;
    }

    if (fluidLevelsRle && fluidLevelsRle.length > 0) {
      let fCursor = 0;
      for (const [lvl, count] of fluidLevelsRle) {
        this.fluidLevels.fill(lvl, fCursor, fCursor + count);
        fCursor += count;
      }
    } else {
      const idWater = this.idOf('water');
      for (let i = 0; i < this.blocks.length; i++) {
        if (this.blocks[i] === idWater) this.fluidLevels[i] = 8;
      }
    }

    this.clearAllChunks();
    this.updateChunksAround(observerPos, true);
  }

  index(x, y, z) {
    const iy = Math.floor(y);
    if (iy < 0 || iy >= this.sizeY) return -1;
    const wx = this.wrapX(x);
    const wz = this.wrapZ(z);
    return iy * this.sizeX * this.sizeZ + wz * this.sizeX + wx;
  }

  unpackIndex(idx) {
    const plane = this.sizeX * this.sizeZ;
    const y = Math.floor(idx / plane);
    const rem = idx - y * plane;
    const z = Math.floor(rem / this.sizeX);
    const x = rem - z * this.sizeX;
    return [x, y, z];
  }

  getBlock(x, y, z) {
    const idx = this.index(x, y, z);
    return idx === -1 ? 0 : this.blocks[idx];
  }

  getWaterLevel(x, y, z) {
    const idx = this.index(x, y, z);
    return idx === -1 ? 0 : (this.fluidLevels[idx] & 0x0f);
  }

  isWaterFalling(x, y, z) {
    const idx = this.index(x, y, z);
    return idx !== -1 && (this.fluidLevels[idx] & 0x10) !== 0;
  }

  getFluidFlowVector(x, y, z) {
    const idWater = this.idOf('water');
    if (this.getBlock(x, y, z) !== idWater) return { vx: 0, vz: 0 };
    const here = this.getWaterLevel(x, y, z) || 8;
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let vx = 0, vz = 0;
    for (const [dx, dz] of dirs) {
      const nbId = this.getBlock(x + dx, y, z + dz);
      if (nbId === idWater) {
        const nbLvl = this.getWaterLevel(x + dx, y, z + dz) || 8;
        const diff = here - nbLvl;
        if (diff > 0) {
          vx += dx * diff;
          vz += dz * diff;
        }
      }
    }
    return { vx, vz };
  }

  isSolid(x, y, z) {
    return Boolean(BLOCKS[this.getBlock(x, y, z)]?.solid);
  }

  isFluid(x, y, z) {
    return Boolean(BLOCKS[this.getBlock(x, y, z)]?.fluid);
  }

  /**
   * Canonical toroidal chunk dirtying: always wraps into [0..numChunks-1] so
   * edits remain visible even after wrapping around the torus multiple times.
   */
  markChunkDirtyAt(wx, wz) {
    const x = this.wrapX(wx);
    const z = this.wrapZ(wz);
    const tcx = Math.floor(x / CHUNK_SIZE);
    const tcz = Math.floor(z / CHUNK_SIZE);
    this.dirtyChunks.add(`${tcx},${tcz}`);

    const lx = x % CHUNK_SIZE;
    const lz = z % CHUNK_SIZE;
    if (lx === 0) this.dirtyChunks.add(`${this.wrapChunkX(tcx - 1)},${tcz}`);
    if (lx === CHUNK_SIZE - 1) this.dirtyChunks.add(`${this.wrapChunkX(tcx + 1)},${tcz}`);
    if (lz === 0) this.dirtyChunks.add(`${tcx},${this.wrapChunkZ(tcz - 1)}`);
    if (lz === CHUNK_SIZE - 1) this.dirtyChunks.add(`${tcx},${this.wrapChunkZ(tcz + 1)}`);
  }

  enqueueWaterNeighborhood(x, y, z) {
    const dirs = [[0,0,0],[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    for (const [dx, dy, dz] of dirs) {
      const ny = Math.floor(y) + dy;
      if (ny <= 0 || ny >= this.sizeY) continue;
      const idx = this.index(x + dx, ny, z + dz);
      if (idx !== -1) this.activeWater.add(idx);
    }
  }

  setBlockRaw(x, y, z, id, fluidLevel = null) {
    const idx = this.index(x, y, z);
    if (idx === -1) return;
    this.blocks[idx] = id;
    if (id === this.idOf('water')) {
      this.fluidLevels[idx] = fluidLevel !== null ? fluidLevel : 8;
    } else {
      this.fluidLevels[idx] = 0;
    }
  }

  setBlock(x, y, z, id, observerPos = null, fluidLevel = null) {
    const iy = Math.floor(y);
    if (iy <= 0 || iy >= this.sizeY) return false;
    const idx = this.index(x, iy, z);
    if (idx === -1) return false;
    const idWater = this.idOf('water');
    const targetLevel = id === idWater ? (fluidLevel !== null ? fluidLevel : 8) : 0;
    if (this.blocks[idx] === id && this.fluidLevels[idx] === targetLevel) return false;

    this.blocks[idx] = id;
    this.fluidLevels[idx] = targetLevel;
    if (id !== this.idOf('polyblock')) {
      this.polyblocks.delete(idx);
    } else if (!this.polyblocks.has(idx)) {
      this.polyblocks.set(idx, new Uint8Array(64).fill(1));
    }
    this.markChunkDirtyAt(Math.floor(x), Math.floor(z));
    this.enqueueWaterNeighborhood(Math.floor(x), iy, Math.floor(z));
    if (observerPos) this.updateChunksAround(observerPos, false);
    return true;
  }

  isPolyblock(x, y, z) {
    return this.getBlock(x, y, z) === this.idOf('polyblock');
  }

  getPolyblockBits(x, y, z) {
    const idx = this.index(x, y, z);
    return idx === -1 ? null : this.polyblocks.get(idx) || null;
  }

  setPolyblockBits(x, y, z, bits) {
    const idx = this.index(x, y, z);
    if (idx === -1) return;
    this.polyblocks.set(idx, bits);
  }

  canWaterDisplace(id) {
    if (id === 0) return true;
    return Boolean(BLOCKS[id]?.cross_plant);
  }

  findDropoffDirections(x, y, z, maxDepth = 4) {
    const idWater = this.idOf('water');
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    let bestDist = maxDepth + 1;
    const bestDirs = [];

    for (const [dx, dz] of dirs) {
      const sx = this.wrapX(x + dx);
      const sz = this.wrapZ(z + dz);
      const sid = this.getBlock(sx, y, sz);
      if (!this.canWaterDisplace(sid) && sid !== idWater) continue;

      const visited = new Set([`${sx},${sz}`]);
      const queue = [[sx, sz, 1]];
      let foundDist = maxDepth + 1;

      while (queue.length > 0) {
        const [cx, cz, d] = queue.shift();
        if (y > 1) {
          const below = this.getBlock(cx, y - 1, cz);
          if (this.canWaterDisplace(below)) {
            foundDist = d;
            break;
          }
        }
        if (d >= maxDepth) continue;
        for (const [nx, nz] of dirs) {
          const tx = this.wrapX(cx + nx);
          const tz = this.wrapZ(cz + nz);
          const key = `${tx},${tz}`;
          if (visited.has(key)) continue;
          visited.add(key);
          const tid = this.getBlock(tx, y, tz);
          if (this.canWaterDisplace(tid) || tid === idWater) {
            queue.push([tx, tz, d + 1]);
          }
        }
      }

      if (foundDist < bestDist) {
        bestDist = foundDist;
        bestDirs.length = 0;
        bestDirs.push([dx, dz]);
      } else if (foundDist === bestDist && foundDist <= maxDepth) {
        bestDirs.push([dx, dz]);
      }
    }

    return bestDirs.length > 0 ? bestDirs : dirs;
  }

  /**
   * Cellular water flow step for offline simulation (mirrors server water physics)
   */
  stepWaterFlow(observerPos = null, maxUpdates = 180) {
    if (this.activeWater.size === 0) return [];
    const idWater = this.idOf('water');
    const batch = [];
    for (const idx of this.activeWater) {
      batch.push(idx);
      if (batch.length >= maxUpdates) break;
    }
    for (const idx of batch) this.activeWater.delete(idx);

    const changes = [];
    const cardinal = [[1, 0], [-1, 0], [0, 1], [0, -1]];

    for (const idx of batch) {
      const [x, y, z] = this.unpackIndex(idx);
      if (y <= 0 || y >= this.sizeY) continue;
      const id = this.blocks[idx];

      // Air cell woken up: check if >=2 adjacent level-8 sources form an infinite pool
      if (id === 0) {
        if (y > 1 && this.isSolid(x, y - 1, z)) {
          let sourceCount = 0;
          for (const [dx, dz] of cardinal) {
            if (this.getBlock(x + dx, y, z + dz) === idWater && this.getWaterLevel(x + dx, y, z + dz) === 8) {
              sourceCount++;
            }
          }
          if (sourceCount >= 2) {
            this.setBlockRaw(x, y, z, idWater, 8);
            this.markChunkDirtyAt(x, z);
            this.enqueueWaterNeighborhood(x, y, z);
            changes.push({ x, y, z, blockId: idWater });
          }
        }
        continue;
      }

      if (id !== idWater) continue;

      const rawLvl = this.fluidLevels[idx] || 8;
      let lvl = rawLvl & 0x0f;
      const isFalling = (rawLvl & 0x10) !== 0;

      // 1. Decay / sustain check for non-source water
      if (lvl < 8) {
        const aboveIsWater = y + 1 < this.sizeY && this.getBlock(x, y + 1, z) === idWater;
        let expected = 0;
        if (aboveIsWater) {
          expected = 7;
        } else {
          let maxCard = 0;
          for (const [dx, dz] of cardinal) {
            if (this.getBlock(x + dx, y, z + dz) === idWater) {
              const nl = this.getWaterLevel(x + dx, y, z + dz);
              if (nl > maxCard) maxCard = nl;
            }
          }
          if (maxCard > 1) expected = maxCard - 1;
        }

        // Check infinite source formation
        if (y > 1 && (this.isSolid(x, y - 1, z) || (this.getBlock(x, y - 1, z) === idWater && this.getWaterLevel(x, y - 1, z) === 8))) {
          let srcNeighbors = 0;
          for (const [dx, dz] of cardinal) {
            if (this.getBlock(x + dx, y, z + dz) === idWater && this.getWaterLevel(x + dx, y, z + dz) === 8) {
              srcNeighbors++;
            }
          }
          if (srcNeighbors >= 2) {
            expected = 8;
          }
        }

        if (expected === 0) {
          this.setBlockRaw(x, y, z, 0, 0);
          this.markChunkDirtyAt(x, z);
          this.enqueueWaterNeighborhood(x, y, z);
          changes.push({ x, y, z, blockId: 0 });
          continue;
        }

        const nextRaw = aboveIsWater ? (0x10 | expected) : expected;
        if (nextRaw !== rawLvl) {
          this.fluidLevels[idx] = nextRaw;
          lvl = expected;
          this.markChunkDirtyAt(x, z);
          this.enqueueWaterNeighborhood(x, y, z);
        }
      }

      // 2. Fall straight down if space below allows
      let canFallDown = false;
      if (y > 1) {
        const belowId = this.getBlock(x, y - 1, z);
        if (this.canWaterDisplace(belowId)) {
          canFallDown = true;
          this.setBlockRaw(x, y - 1, z, idWater, 0x10 | 7);
          this.markChunkDirtyAt(x, z);
          this.enqueueWaterNeighborhood(x, y - 1, z);
          changes.push({ x, y: y - 1, z, blockId: idWater });
        } else if (belowId === idWater) {
          const belowLvl = this.getWaterLevel(x, y - 1, z);
          if (belowLvl < 7 && !this.isWaterFalling(x, y - 1, z)) {
            this.setBlockRaw(x, y - 1, z, idWater, 0x10 | 7);
            this.markChunkDirtyAt(x, z);
            this.enqueueWaterNeighborhood(x, y - 1, z);
          }
        }
      }

      // 3. Spread horizontally when supported below (or when source)
      if (!canFallDown && lvl > 1 && (!isFalling || lvl === 8 || this.isSolid(x, y - 1, z))) {
        const belowId = y > 1 ? this.getBlock(x, y - 1, z) : 1;
        const onSolidOrFullWater = this.isSolid(x, y - 1, z) || (belowId === idWater && this.getWaterLevel(x, y - 1, z) === 8);
        if (onSolidOrFullWater || lvl === 8) {
          const spreadDirs = this.findDropoffDirections(x, y, z, 4);
          const nextLvl = lvl - 1;
          for (const [dx, dz] of spreadDirs) {
            const nx = this.wrapX(x + dx);
            const nz = this.wrapZ(z + dz);
            const nId = this.getBlock(nx, y, nz);
            if (this.canWaterDisplace(nId)) {
              this.setBlockRaw(nx, y, nz, idWater, nextLvl);
              this.markChunkDirtyAt(nx, nz);
              this.enqueueWaterNeighborhood(nx, y, nz);
              changes.push({ x: nx, y, z: nz, blockId: idWater });
            } else if (nId === idWater) {
              const curLvl = this.getWaterLevel(nx, y, nz);
              if (curLvl < nextLvl && !this.isWaterFalling(nx, y, nz)) {
                this.setBlockRaw(nx, y, nz, idWater, nextLvl);
                this.markChunkDirtyAt(nx, nz);
                this.enqueueWaterNeighborhood(nx, y, nz);
              }
            }
          }
        }
      }
    }

    if (observerPos && this.dirtyChunks.size > 0) {
      this.updateChunksAround(observerPos, false);
    }
    return changes;
  }

  getLocalMetric(x, y, z) {
    let totalMass = 0;
    let fluidCount = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          const id = this.getBlock(x + dx, y + dy, z + dz);
          const props = BLOCKS[id];
          if (!props) continue;
          totalMass += props.mass;
          if (props.fluid) fluidCount++;
        }
      }
    }
    if (fluidCount > 25) return 1.24;
    const metric = 1.08 - (totalMass / 180) * 0.36;
    return Math.max(0.68, Math.min(1.25, metric));
  }

  hasCatalystNear(cx, cy, cz, catId) {
    for (let dy = -2; dy <= 2; dy++) {
      const ny = cy + dy;
      if (ny <= 0 || ny >= this.sizeY) continue;
      for (let dz = -2; dz <= 2; dz++) {
        for (let dx = -2; dx <= 2; dx++) {
          if (this.getBlock(cx + dx, ny, cz + dz) === catId) return true;
        }
      }
    }
    return false;
  }

  advanceCausalStepLocal(focusX, focusY, focusZ, observerPos) {
    this.tau += 1;
    const radius = 5;
    const dirs = [[1,0,0],[-1,0,0],[0,1,0],[0,-1,0],[0,0,1],[0,0,-1]];
    const triggered = [];
    const createdMatters = [];
    const reacted = new Set();

    outer: for (let dy = -radius; dy <= radius; dy++) {
      const y = Math.floor(focusY) + dy;
      if (y <= 0 || y >= this.sizeY - 1) continue;
      for (let dz = -radius; dz <= radius; dz++) {
        const wz = this.wrapZ(focusZ + dz);
        for (let dx = -radius; dx <= radius; dx++) {
          const wx = this.wrapX(focusX + dx);
          const keyA = `${wx},${y},${wz}`;
          if (reacted.has(keyA)) continue;

          const idA = this.getBlock(wx, y, wz);
          if (idA === 0) continue;

          for (const [ox, oy, oz] of dirs) {
            const ny = y + oy;
            if (ny <= 0 || ny >= this.sizeY - 1) continue;
            const nx = this.wrapX(wx + ox);
            const nz = this.wrapZ(wz + oz);
            const keyB = `${nx},${ny},${nz}`;
            if (reacted.has(keyB)) continue;

            const idB = this.getBlock(nx, ny, nz);
            if (idB === 0) continue;

            const rule = REACTIONS.find((r) => {
              const ra = this.idOf(r.reactant_a);
              const rb = this.idOf(r.reactant_b);
              const forward = ra === idA && rb === idB;
              const reverse = ra === idB && rb === idA;
              if (!forward && !reverse) return false;
              if (r.catalyst) {
                return this.hasCatalystNear(wx, y, wz, this.idOf(r.catalyst));
              }
              return true;
            });

            let resolved = null;
            if (rule) {
              const isReverse = this.idOf(rule.reactant_a) === idB && this.idOf(rule.reactant_b) === idA;
              resolved = {
                name: rule.name,
                prodA: this.idOf(isReverse ? rule.product_b : rule.product_a),
                prodB: this.idOf(isReverse ? rule.product_a : rule.product_b),
              };
            } else {
              const synth = synthesizeUncreatedLocal(idA, idB);
              if (synth) {
                if (synth.created) createdMatters.push(synth.created);
                resolved = { name: synth.name, prodA: synth.productA, prodB: synth.productB };
              }
            }

            if (resolved) {
              this.setBlockRaw(wx, y, wz, resolved.prodA);
              this.setBlockRaw(nx, ny, nz, resolved.prodB);
              this.markChunkDirtyAt(wx, wz);
              this.markChunkDirtyAt(nx, nz);
              this.enqueueWaterNeighborhood(wx, y, wz);
              this.enqueueWaterNeighborhood(nx, ny, nz);
              reacted.add(keyA);
              reacted.add(keyB);
              triggered.push(resolved.name);
              if (triggered.length >= 4) break outer;
              break;
            }
          }
        }
      }
    }

    const emitters = [];
    const loose = [];
    const idWater = this.idOf('water');

    for (let dy = -radius; dy <= radius; dy++) {
      const y = Math.floor(focusY) + dy;
      if (y <= 0 || y >= this.sizeY) continue;
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const wx = this.wrapX(focusX + dx);
          const wz = this.wrapZ(focusZ + dz);
          const id = this.getBlock(wx, y, wz);
          if (id === 0) continue;
          const props = BLOCKS[id];
          if (!props) continue;
          if (props.polarity !== 0) emitters.push([wx, y, wz, props.polarity]);
          else if (props.loose && id !== idWater) loose.push([wx, y, wz, id]);
        }
      }
    }

    for (const [ex, ey, ez, polarity] of emitters) {
      for (const [dx, dy, dz] of dirs) {
        if (polarity < 0) {
          const tx = this.wrapX(ex + dx);
          const ty = ey + dy;
          const tz = this.wrapZ(ez + dz);
          if (ty <= 0 || ty >= this.sizeY - 1) continue;
          const tid = this.getBlock(tx, ty, tz);
          if (tid === 0 || BLOCKS[tid]?.anchored) continue;

          const destX = this.wrapX(ex + dx * 2);
          const destY = ey + dy * 2;
          const destZ = this.wrapZ(ez + dz * 2);
          if (destY <= 0 || destY >= this.sizeY) continue;

          if (this.getBlock(destX, destY, destZ) === 0) {
            this.setBlockRaw(tx, ty, tz, 0);
            this.setBlockRaw(destX, destY, destZ, tid);
            this.markChunkDirtyAt(tx, tz);
            this.markChunkDirtyAt(destX, destZ);
            this.enqueueWaterNeighborhood(tx, ty, tz);
            this.enqueueWaterNeighborhood(destX, destY, destZ);
          }
        } else if (polarity > 0) {
          const mx = this.wrapX(ex + dx);
          const my = ey + dy;
          const mz = this.wrapZ(ez + dz);
          if (my <= 0 || my >= this.sizeY - 1 || this.getBlock(mx, my, mz) !== 0) continue;

          const sx = this.wrapX(ex + dx * 2);
          const sy = ey + dy * 2;
          const sz = this.wrapZ(ez + dz * 2);
          if (sy <= 0 || sy >= this.sizeY) continue;
          const sid = this.getBlock(sx, sy, sz);
          if (sid !== 0 && BLOCKS[sid]?.ferrous && !BLOCKS[sid]?.anchored) {
            this.setBlockRaw(sx, sy, sz, 0);
            this.setBlockRaw(mx, my, mz, sid);
            this.markChunkDirtyAt(sx, sz);
            this.markChunkDirtyAt(mx, mz);
            this.enqueueWaterNeighborhood(sx, sy, sz);
            this.enqueueWaterNeighborhood(mx, my, mz);
          }
        }
      }
    }

    loose.sort((a, b) => a[1] - b[1]);
    for (const [lx, ly, lz, id] of loose) {
      if (ly <= 1 || this.getBlock(lx, ly, lz) !== id) continue;
      const below = this.getBlock(lx, ly - 1, lz);
      if (below === 0 || below === idWater) {
        const displaced = below === idWater ? idWater : 0;
        this.setBlockRaw(lx, ly, lz, displaced, displaced === idWater ? 8 : 0);
        this.setBlockRaw(lx, ly - 1, lz, id);
        this.markChunkDirtyAt(lx, lz);
        this.enqueueWaterNeighborhood(lx, ly, lz);
      }
    }

    if (observerPos) this.updateChunksAround(observerPos, false);
    return { triggered, createdMatters };
  }

  clearAllChunks() {
    for (const slot of this.chunkSlots.values()) {
      this.scene.remove(slot.mesh);
    }
    this.chunkSlots.clear();
    for (const geo of this.canonicalGeos.values()) {
      geo.dispose();
    }
    this.canonicalGeos.clear();
    this.dirtyChunks.clear();
  }

  /**
   * 7x Expanded Circular Horizon Manager using canonical toroidal chunk geometries
   * + GPU vertex-shader horizon curvature (zero CPU rebuild on player movement!)
   */
  updateChunksAround(observerPos, forceAll = false) {
    const obsCx = Math.floor(observerPos.x / CHUNK_SIZE);
    const obsCz = Math.floor(observerPos.z / CHUNK_SIZE);

    if (forceAll) {
      this.clearAllChunks();
    }

    const movedSlot = obsCx !== this.lastObserverSlot.cx || obsCz !== this.lastObserverSlot.cz;
    this.lastObserverSlot = { cx: obsCx, cz: obsCz };

    const wantedSlots = new Map();
    const rSq = (VIEW_CHUNK_RADIUS + 0.5) * (VIEW_CHUNK_RADIUS + 0.5);
    for (let dz = -VIEW_CHUNK_RADIUS; dz <= VIEW_CHUNK_RADIUS; dz++) {
      for (let dx = -VIEW_CHUNK_RADIUS; dx <= VIEW_CHUNK_RADIUS; dx++) {
        if (dx * dx + dz * dz > rSq) continue;
        const cx = obsCx + dx;
        const cz = obsCz + dz;
        const tcx = this.wrapChunkX(cx);
        const tcz = this.wrapChunkZ(cz);
        wantedSlots.set(`${cx},${cz}`, { cx, cz, tcx, tcz, tkey: `${tcx},${tcz}` });
      }
    }

    if (movedSlot || forceAll) {
      // Remove out-of-range chunk slots
      for (const [key, slot] of this.chunkSlots.entries()) {
        if (!wantedSlots.has(key)) {
          this.scene.remove(slot.mesh);
          this.chunkSlots.delete(key);
        }
      }
    }

    // Rebuild any dirty or missing canonical geometries (and limit non-dirty initial builds only if needed)
    const neededCanonicals = new Map();
    for (const info of wantedSlots.values()) {
      neededCanonicals.set(info.tkey, [info.tcx, info.tcz]);
    }

    const rebuiltKeys = new Set();
    for (const [tkey, [tcx, tcz]] of neededCanonicals.entries()) {
      if (!this.canonicalGeos.has(tkey) || this.dirtyChunks.has(tkey)) {
        const geo = this.buildCanonicalChunkGeometry(tcx, tcz);
        const oldGeo = this.canonicalGeos.get(tkey);
        if (oldGeo) oldGeo.dispose();
        this.canonicalGeos.set(tkey, geo);
        this.dirtyChunks.delete(tkey);
        rebuiltKeys.add(tkey);
      }
    }

    // Attach or refresh slot meshes
    for (const [key, info] of wantedSlots.entries()) {
      const geo = this.canonicalGeos.get(info.tkey);
      if (!geo) continue;
      let slot = this.chunkSlots.get(key);
      if (!slot) {
        const mesh = new THREE.Mesh(geo, MATERIALS);
        mesh.position.set(info.cx * CHUNK_SIZE, 0, info.cz * CHUNK_SIZE);
        this.scene.add(mesh);
        slot = { mesh, tkey: info.tkey };
        this.chunkSlots.set(key, slot);
      } else if (rebuiltKeys.has(info.tkey)) {
        slot.mesh.geometry = geo;
      }
    }
  }

  getWaterCornerHeight(wx, y, wz, ox, oz) {
    const idWater = this.idOf('water');
    if (y + 1 < this.sizeY && this.getBlock(wx, y + 1, wz) === idWater) {
      return 1.0;
    }
    let sum = 0;
    let weight = 0;
    for (let dz = oz - 1; dz <= oz; dz++) {
      for (let dx = ox - 1; dx <= ox; dx++) {
        const sx = wx + dx;
        const sz = wz + dz;
        if (y + 1 < this.sizeY && this.getBlock(sx, y + 1, sz) === idWater) {
          return 1.0;
        }
        const b = this.getBlock(sx, y, sz);
        if (b === idWater) {
          const lvl = this.getWaterLevel(sx, y, sz) || 8;
          if (lvl === 8) {
            sum += 0.88;
            weight += 1;
          } else {
            sum += (lvl / 8) * 0.82 + 0.06;
            weight += 1;
          }
        } else if (!BLOCKS[b]?.solid) {
          sum += 0.08;
          weight += 1;
        }
      }
    }
    return weight > 0 ? sum / weight : 0.88;
  }

  isOpaqueOccluder(x, y, z) {
    const b = this.getBlock(x, y, z);
    const def = BLOCKS[b];
    return Boolean(def?.solid && !def?.transparent && !def?.cross_plant);
  }

  computeCornerAO(wx, y, wz, dir, corner) {
    // Simple crisp 3-sample corner ambient occlusion for opaque voxel faces
    const [nx, ny, nz] = dir;
    const cx = corner[0] === 1 ? 1 : -1;
    const cy = corner[1] === 1 ? 1 : -1;
    const cz = corner[2] === 1 ? 1 : -1;

    let s1 = 0, s2 = 0, c = 0;
    if (ny !== 0) {
      s1 = this.isOpaqueOccluder(wx + cx, y + ny, wz) ? 1 : 0;
      s2 = this.isOpaqueOccluder(wx, y + ny, wz + cz) ? 1 : 0;
      c = this.isOpaqueOccluder(wx + cx, y + ny, wz + cz) ? 1 : 0;
    } else if (nx !== 0) {
      s1 = this.isOpaqueOccluder(wx + nx, y + cy, wz) ? 1 : 0;
      s2 = this.isOpaqueOccluder(wx + nx, y, wz + cz) ? 1 : 0;
      c = this.isOpaqueOccluder(wx + nx, y + cy, wz + cz) ? 1 : 0;
    } else {
      s1 = this.isOpaqueOccluder(wx + cx, y, wz + nz) ? 1 : 0;
      s2 = this.isOpaqueOccluder(wx, y + cy, wz + nz) ? 1 : 0;
      c = this.isOpaqueOccluder(wx + cx, y + cy, wz + nz) ? 1 : 0;
    }
    const occ = (s1 && s2) ? 3 : (s1 + s2 + c);
    return 1.0 - occ * 0.11;
  }

  buildCanonicalChunkGeometry(tcx, tcz) {
    const buckets = MATERIALS.map(() => ({
      positions: [],
      normals: [],
      colors: [],
      uvs: [],
      indices: [],
    }));

    const startX = tcx * CHUNK_SIZE;
    const startZ = tcz * CHUNK_SIZE;
    const idWater = this.idOf('water');

    for (let y = 0; y < this.sizeY; y++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wz = startZ + lz;
        if (wz >= this.sizeZ) continue;
        for (let lx = 0; lx < CHUNK_SIZE; lx++) {
          const wx = startX + lx;
          if (wx >= this.sizeX) continue;

          const id = this.getBlock(wx, y, wz);
          if (id === 0) continue;

          const blockDef = BLOCKS[id];
          if (!blockDef) continue;
          if (blockDef.is_polyblock) continue;

          const passIdx = getBlockRenderPass(id);
          const bucket = buckets[passIdx];
          if (!bucket) continue;

          // Walk-through X-crossed flora
          if (blockDef.cross_plant) {
            const tileIdx = getBlockTileIndex(id, 'side');
            const [u0, v0, u1, v1] = getTileUV(tileIdx);
            const uvCorners = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
            const quads = [
              [[0.15, 0, 0.15], [0.85, 0, 0.85], [0.85, 0.92, 0.85], [0.15, 0.92, 0.15]],
              [[0.15, 0, 0.85], [0.85, 0, 0.15], [0.85, 0.92, 0.15], [0.15, 0.92, 0.85]],
            ];
            for (const q of quads) {
              const vertStart = bucket.positions.length / 3;
              for (let i = 0; i < 4; i++) {
                bucket.positions.push(lx + q[i][0], y + q[i][1], lz + q[i][2]);
                bucket.normals.push(0, 1, 0);
                bucket.colors.push(0.96, 0.99, 0.96);
                bucket.uvs.push(uvCorners[i][0], uvCorners[i][1]);
              }
              bucket.indices.push(
                vertStart, vertStart + 1, vertStart + 2,
                vertStart, vertStart + 2, vertStart + 3
              );
            }
            continue;
          }

          const isWater = id === idWater;
          const isTransparent = Boolean(blockDef.transparent);
          let waterCornerH = null;
          if (isWater) {
            waterCornerH = [
              this.getWaterCornerHeight(wx, y, wz, 0, 0),
              this.getWaterCornerHeight(wx, y, wz, 1, 0),
              this.getWaterCornerHeight(wx, y, wz, 0, 1),
              this.getWaterCornerHeight(wx, y, wz, 1, 1),
            ];
          }

          for (const face of FACES) {
            const nx = wx + face.dir[0];
            const ny = y + face.dir[1];
            const nz = wz + face.dir[2];

            const neighborId = this.getBlock(nx, ny, nz);
            const neighborDef = BLOCKS[neighborId];

            if (neighborDef?.solid && !neighborDef?.transparent && !neighborDef?.cross_plant) continue;
            if (isTransparent) {
              if (isWater && neighborId === idWater) {
                continue;
              } else if (neighborId === id) {
                continue;
              } else if (neighborDef?.transparent && !neighborDef?.cross_plant) {
                if (isWater && neighborDef?.solid) continue;
              }
            }

            const tileIdx = getBlockTileIndex(id, face.type);
            const [u0, v0, u1, v1] = getTileUV(tileIdx);
            const uvCorners = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
            const vertStart = bucket.positions.length / 3;
            const s = face.shade;

            const aos = [];
            for (let i = 0; i < 4; i++) {
              const c = face.corners[i];
              let cy = y + c[1];
              if (isWater && face.topCorners[i]) {
                const cornerIdx = (c[2] * 2) + c[0];
                cy = y + waterCornerH[cornerIdx];
              }
              bucket.positions.push(lx + c[0], cy, lz + c[2]);
              bucket.normals.push(face.dir[0], face.dir[1], face.dir[2]);

              const ao = (!isTransparent && !blockDef.luminous)
                ? this.computeCornerAO(wx, y, wz, face.dir, c)
                : 1.0;
              aos.push(ao);
              const shade = s * ao;
              bucket.colors.push(shade, shade, shade);
              bucket.uvs.push(uvCorners[i][0], uvCorners[i][1]);
            }

            // Flip quad diagonal based on AO to prevent anisotropy artifacts
            if (aos[0] + aos[2] < aos[1] + aos[3]) {
              bucket.indices.push(
                vertStart + 1, vertStart + 2, vertStart + 3,
                vertStart + 1, vertStart + 3, vertStart
              );
            } else {
              bucket.indices.push(
                vertStart, vertStart + 1, vertStart + 2,
                vertStart, vertStart + 2, vertStart + 3
              );
            }
          }
        }
      }
    }

    const geometry = new THREE.BufferGeometry();
    let totalVerts = 0;
    let totalIndices = 0;
    for (const b of buckets) {
      totalVerts += b.positions.length / 3;
      totalIndices += b.indices.length;
    }

    const positions = new Float32Array(totalVerts * 3);
    const normals = new Float32Array(totalVerts * 3);
    const colors = new Float32Array(totalVerts * 3);
    const uvs = new Float32Array(totalVerts * 2);
    const indices = new Uint32Array(totalIndices);

    let vCursor = 0;
    let iCursor = 0;

    buckets.forEach((b, matIndex) => {
      if (b.indices.length === 0) return;
      const indexStart = iCursor;
      const vertCount = b.positions.length / 3;

      positions.set(b.positions, vCursor * 3);
      normals.set(b.normals, vCursor * 3);
      colors.set(b.colors, vCursor * 3);
      uvs.set(b.uvs, vCursor * 2);

      for (let i = 0; i < b.indices.length; i++) {
        indices[iCursor++] = b.indices[i] + vCursor;
      }

      geometry.addGroup(indexStart, b.indices.length, matIndex);
      vCursor += vertCount;
    });

    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    geometry.setIndex(new THREE.BufferAttribute(indices, 1));

    // Expanded bounding volume for GPU horizon curvature
    geometry.boundingBox = new THREE.Box3(
      new THREE.Vector3(-1, -24, -1),
      new THREE.Vector3(CHUNK_SIZE + 1, this.sizeY + 4, CHUNK_SIZE + 1)
    );
    geometry.boundingSphere = new THREE.Sphere(
      new THREE.Vector3(CHUNK_SIZE * 0.5, this.sizeY * 0.3, CHUNK_SIZE * 0.5),
      CHUNK_SIZE * 1.4
    );

    return geometry;
  }
}
