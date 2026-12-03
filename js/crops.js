import { BLOCKS, BLOCKS_BY_KEY, getCropStageBlock } from './blocks.js';
import { CROPS_CONFIG } from './items.js';

const WEATHER_GROWTH = {
  clear: 1.0,
  overcast: 0.8,
  rain: 1.15,
  storm: 0.9,
  snow: 0.4,
  blizzard: 0.2,
  sandstorm: 0.6,
  aurora: 1.3,
  ember_ash: 0.5,
};

const CARDINAL = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

export class CropManager {
  constructor(world, callbacks = {}) {
    this.world = world;
    this.callbacks = callbacks;
    this.timer = 0;
    this.weatherTimer = 0;
    this.snowTimer = 0;
  }

  resolveCrop(blockId) {
    const def = BLOCKS[blockId];
    if (!def?.crop) return null;
    const cfg = CROPS_CONFIG[def.crop];
    if (!cfg) return null;
    const stage = def.crop_stage === undefined ? 3 : def.crop_stage;
    return { key: def.crop, cfg, stage, mature: stage >= 3 };
  }

  isCropAt(x, y, z) {
    return Boolean(this.resolveCrop(this.world.getBlock(x, y, z)));
  }

  plant(x, y, z, cropKey) {
    const cfg = CROPS_CONFIG[cropKey];
    const stageBlock = getCropStageBlock(cropKey, 0);
    if (!cfg || !stageBlock) return false;
    const groundId = this.world.getBlock(x, y - 1, z);
    const groundKey = BLOCKS[groundId]?.key;
    const canPlant =
      groundKey === 'farmland' ||
      groundKey === 'wet_farmland' ||
      (cfg.preferred_weather === 'rain' && groundKey === 'grass');
    if (!canPlant) return false;
    if (this.world.getBlock(x, y, z) !== 0) return false;

    if (!this.world.setBlock(x, y, z, stageBlock.id)) return false;
    const idx = this.world.index(x, y, z);
    if (idx !== -1) {
      this.world.crops.set(idx, {
        cropKey,
        stage: 0,
        timer: 0,
        hydrated: groundKey === 'wet_farmland',
      });
    }
    this.callbacks.onBlockChanged?.(x, y, z, stageBlock.id);
    return true;
  }

  hydrateArea(cx, cy, cz, radius = 2, boost = true) {
    const idFarm = this.world.idOf('farmland');
    const idWet = this.world.idOf('wet_farmland');
    let changed = 0;
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        const x = this.world.wrapX(cx + dx);
        const z = this.world.wrapZ(cz + dz);
        for (let dy = -1; dy <= 1; dy++) {
          const y = cy + dy;
          const id = this.world.getBlock(x, y, z);
          if (id === idFarm && changed < 40) {
            if (this.world.setBlock(x, y, z, idWet)) {
              this.callbacks.onBlockChanged?.(x, y, z, idWet);
              changed++;
            }
          }
          const cropState = this.world.crops.get(this.world.index(x, y, z));
          if (cropState && boost) cropState.hydrated = true;
        }
      }
    }
    return changed;
  }

  growNear(cx, cy, cz, radius = 4, seconds = 6) {
    let grown = 0;
    for (const [idx, state] of this.world.crops.entries()) {
      const [x, y, z] = this.world.unpackIndex(idx);
      if (Math.abs(this.world.shortestDelta(x, cx, this.world.sizeX)) > radius) continue;
      if (Math.abs(this.world.shortestDelta(z, cz, this.world.sizeZ)) > radius) continue;
      if (Math.abs(y - cy) > 4) continue;
      this.advance(state, idx, seconds);
      grown++;
    }
    return grown;
  }

  advance(state, idx, seconds) {
    if (state.stage >= 3) return;
    const cfg = CROPS_CONFIG[state.cropKey];
    if (!cfg) return;
    state.timer += seconds;
    const stepTime = cfg.grow_seconds / 3;
    while (state.timer >= stepTime && state.stage < 3) {
      state.timer -= stepTime;
      state.stage += 1;
      const [x, y, z] = this.world.unpackIndex(idx);
      if (state.stage >= 3) {
        const matureKey = cfg.block_key;
        const matureId = BLOCKS_BY_KEY[matureKey]?.id ?? 0;
        if (matureId) {
          this.world.setBlockRaw(x, y, z, matureId);
          this.world.markChunkDirtyAt(x, z);
          this.callbacks.onBlockChanged?.(x, y, z, matureId);
          this.callbacks.onCropMature?.(x, y, z, state.cropKey);
        }
      } else {
        const stageBlock = getCropStageBlock(state.cropKey, state.stage);
        if (stageBlock) {
          this.world.setBlockRaw(x, y, z, stageBlock.id);
          this.world.markChunkDirtyAt(x, z);
          this.callbacks.onBlockChanged?.(x, y, z, stageBlock.id);
        }
      }
    }
  }

  harvestAt(x, y, z) {
    const id = this.world.getBlock(x, y, z);
    const info = this.resolveCrop(id);
    if (!info) return null;
    const idx = this.world.index(x, y, z);
    const drops = [];
    const cfg = info.cfg;

    if (info.mature) {
      const fruitCount = cfg.fruit_min + Math.floor(Math.random() * (cfg.fruit_max - cfg.fruit_min + 1));
      drops.push({ kind: 'item', id: cfg.fruit_item, count: fruitCount });
      if (Math.random() < 0.75) {
        drops.push({ kind: 'item', id: cfg.seed_item, count: 1 + Math.floor(Math.random() * (cfg.seed_bonus || 1)) });
      }
      if (cfg.regrows) {
        const stage2 = getCropStageBlock(info.key, 2);
        if (stage2) {
          this.world.setBlockRaw(x, y, z, stage2.id);
          this.world.markChunkDirtyAt(x, z);
          this.callbacks.onBlockChanged?.(x, y, z, stage2.id);
        }
        if (idx !== -1) {
          this.world.crops.set(idx, { cropKey: info.key, stage: 2, timer: cfg.grow_seconds * 0.7, hydrated: true });
        }
      } else {
        this.world.setBlockRaw(x, y, z, 0);
        this.world.markChunkDirtyAt(x, z);
        this.callbacks.onBlockChanged?.(x, y, z, 0);
        if (idx !== -1) this.world.crops.delete(idx);
      }
    } else {
      drops.push({ kind: 'item', id: cfg.seed_item, count: 1 });
      this.world.setBlockRaw(x, y, z, 0);
      this.world.markChunkDirtyAt(x, z);
      this.callbacks.onBlockChanged?.(x, y, z, 0);
      if (idx !== -1) this.world.crops.delete(idx);
    }
    return drops;
  }

  update(dt, player, weatherKey) {
    const weather = weatherKey || 'clear';
    this.timer += dt;
    if (this.timer < 0.5) return;
    const tick = this.timer;
    this.timer = 0;

    for (const [idx, state] of this.world.crops.entries()) {
      const [x, y, z] = this.world.unpackIndex(idx);
      if (Math.abs(this.world.shortestDelta(x, player.pos.x, this.world.sizeX)) > 72) continue;
      if (Math.abs(this.world.shortestDelta(z, player.pos.z, this.world.sizeZ)) > 72) continue;
      const id = this.world.getBlock(x, y, z);
      const info = this.resolveCrop(id);
      if (!info || info.key !== state.cropKey) {
        this.world.crops.delete(idx);
        continue;
      }
      const cfg = state.cropKey ? CROPS_CONFIG[state.cropKey] : null;
      if (!cfg || state.stage >= 3) continue;

      const pref = cfg.preferred_weather;
      let factor = WEATHER_GROWTH[weather] ?? 1;
      if (weather === pref) factor *= 2.1;
      if (weather === 'aurora' && state.cropKey === 'starfruit') factor *= 1.8;
      if (weather === 'sandstorm' && state.cropKey === 'ember_pepper') factor *= 2.4;
      if (state.hydrated) factor *= 1.55;
      if (weather === 'rain' || weather === 'storm') state.hydrated = true;

      this.advance(state, idx, tick * factor);
    }

    this.applyWeatherToWorld(dt, player, weather);
  }

  applyWeatherToWorld(dt, player, weather) {
    this.weatherTimer += dt;
    this.snowTimer += dt;
    const px = Math.floor(player.pos.x);
    const pz = Math.floor(player.pos.z);
    const py = Math.floor(player.pos.y);

    if (weather === 'rain' || weather === 'storm') {
      if (this.weatherTimer >= 0.9) {
        this.weatherTimer = 0;
        this.hydrateArea(px, py, pz, 5);
        for (let i = 0; i < 6; i++) {
          const rx = px + Math.floor((Math.random() - 0.5) * 12);
          const rz = pz + Math.floor((Math.random() - 0.5) * 12);
          this.hydrateArea(rx, py, rz, 1, false);
        }
      }
      return;
    }

    if (weather === 'snow' || weather === 'blizzard') {
      if (this.snowTimer >= (weather === 'blizzard' ? 0.45 : 0.9)) {
        this.snowTimer = 0;
        const idSnow = this.world.idOf('snow_layer');
        for (let i = 0; i < (weather === 'blizzard' ? 7 : 3); i++) {
          const rx = Math.floor(player.pos.x + (Math.random() - 0.5) * 18);
          const rz = Math.floor(player.pos.z + (Math.random() - 0.5) * 18);
          for (let yy = py + 4; yy >= py - 6; yy--) {
            if (yy < 1 || yy >= this.world.sizeY - 1) continue;
            const groundId = this.world.getBlock(rx, yy, rz);
            const ground = BLOCKS[groundId];
            if (!ground?.solid) continue;
            if (this.world.getBlock(rx, yy + 1, rz) === 0) {
              if (this.world.setBlock(rx, yy + 1, rz, idSnow)) {
                this.callbacks.onBlockChanged?.(this.world.wrapX(rx), yy + 1, this.world.wrapZ(rz), idSnow);
              }
            }
            break;
          }
        }
      }
      return;
    }

    // Clear / dry weather melts surface snow and dries farmland gradually
    const drying = weather === 'clear' || weather === 'overcast' || weather === 'sandstorm';
    if (drying && this.weatherTimer >= (weather === 'sandstorm' ? 0.7 : 1.6)) {
      this.weatherTimer = 0;
      const idSnow = this.world.idOf('snow_layer');
      const idWet = this.world.idOf('wet_farmland');
      const idFarm = this.world.idOf('farmland');
      for (let i = 0; i < 10; i++) {
        const rx = Math.floor(player.pos.x + (Math.random() - 0.5) * 16);
        const rz = Math.floor(player.pos.z + (Math.random() - 0.5) * 16);
        for (let yy = py + 4; yy >= py - 5; yy--) {
          if (yy < 1 || yy >= this.world.sizeY - 1) continue;
          const id = this.world.getBlock(rx, yy, rz);
          if (id === idSnow) {
            if (this.world.setBlock(rx, yy, rz, 0)) {
              this.callbacks.onBlockChanged?.(this.world.wrapX(rx), yy, this.world.wrapZ(rz), 0);
            }
            break;
          }
          if (id === idWet) {
            if (this.world.setBlock(rx, yy, rz, idFarm)) {
              this.callbacks.onBlockChanged?.(this.world.wrapX(rx), yy, this.world.wrapZ(rz), idFarm);
            }
            break;
          }
          if (BLOCKS[id]?.solid) break;
        }
      }
    }
  }

  cropKeys() {
    return Object.keys(CROPS_CONFIG);
  }

  stageBlockFor(cropKey, stage) {
    return getCropStageBlock(cropKey, stage);
  }
}
