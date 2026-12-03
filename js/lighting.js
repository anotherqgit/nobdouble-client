import * as THREE from 'three';
import { BLOCKS } from './blocks.js';

const COLORS = {
  torch: 0xffb45c,
  lantern: 0xfff0b0,
  ember_block: 0xff7a30,
  ember_pepper: 0xff8a3c,
  crop_ember_pepper: 0xff8a3c,
  crop_starfruit: 0xfff3a0,
  starfruit: 0xfff3a0,
  crop_starfruit: 0xfff3a0,
  invention_core: 0x7effd4,
  workstation_kiln: 0xff9a4a,
  workstation_inventor: 0x7ef0ff,
  astral_forge: 0xffc24a,
  aether_crystal: 0xbff8ff,
};

export class LightingManager {
  constructor(scene) {
    this.scene = scene;
    this.pool = [];
    this.temp = [];
    this.scanTimer = 0;
    for (let i = 0; i < 10; i++) {
      const light = new THREE.PointLight(0xffb45c, 0, 11, 2);
      light.visible = false;
      scene.add(light);
      this.pool.push(light);
    }
  }

  addTemporary(x, y, z, color = 0x7effd4, intensity = 1.6, life = 1.4) {
    this.temp.push({ x, y, z, color, intensity, life, maxLife: life });
  }

  update(player, dt, enabled = true) {
    for (let i = this.temp.length - 1; i >= 0; i--) {
      this.temp[i].life -= dt;
      if (this.temp[i].life <= 0) this.temp.splice(i, 1);
    }
    if (!enabled) {
      for (const light of this.pool) light.intensity = 0;
      return;
    }

    this.scanTimer += dt;
    const sources = this.scanTimer >= 0.3 ? this.scan(player) : this.lastSources || [];
    this.scanTimer = this.scanTimer >= 0.3 ? 0 : this.scanTimer;
    this.lastSources = sources;

    const all = sources.concat(
      this.temp.map((t) => ({
        x: t.x + 0.5,
        y: t.y + 0.5,
        z: t.z + 0.5,
        level: 13,
        color: t.color,
        intensity: (t.intensity * t.life) / t.maxLife,
      }))
    );

    for (let i = 0; i < this.pool.length; i++) {
      const light = this.pool[i];
      const src = all[i];
      if (!src) {
        light.intensity += (0 - light.intensity) * Math.min(1, dt * 8);
        if (light.intensity < 0.01) light.visible = false;
        continue;
      }
      const relX = this.worldShortest(src.x, player.pos.x, player.worldSizeX);
      const relZ = this.worldShortest(src.z, player.pos.z, player.worldSizeZ);
      light.position.set(player.pos.x + relX, src.y, player.pos.z + relZ);
      light.color.set(src.color ?? COLORS[src.key] ?? 0xffc070);
      const flicker = src.key === 'torch' ? 0.86 + Math.sin(performance.now() * 0.013 + src.x) * 0.14 : 1;
      const target = ((src.level || 12) / 15) * 1.7 * (src.intensity ?? 1) * flicker;
      light.intensity += (target - light.intensity) * Math.min(1, dt * 10);
      light.visible = true;
    }
  }

  worldShortest(value, origin, size) {
    let d = (value - origin) % size;
    if (d > size / 2) d -= size;
    if (d < -size / 2) d += size;
    return d;
  }

  scan(player) {
    const found = [];
    if (!this.world) return found;
    const px = Math.floor(player.pos.x);
    const py = Math.floor(player.pos.y);
    const pz = Math.floor(player.pos.z);
    for (let dy = -6; dy <= 8; dy++) {
      for (let dz = -18; dz <= 18; dz += 1) {
        for (let dx = -18; dx <= 18; dx += 1) {
          const d2 = dx * dx + dz * dz;
          if (d2 > 380) continue;
          const id = this.world.getBlock(px + dx, py + dy, pz + dz);
          if (id === 0) continue;
          const def = BLOCKS[id];
          if (!def?.luminous) continue;
          found.push({
            x: px + dx,
            y: py + dy,
            z: pz + dz,
            level: def.light_level || 10,
            key: def.key,
          });
        }
      }
    }
    found.sort((a, b) => {
      const da = (a.x - px) ** 2 + (a.z - pz) ** 2;
      const db = (b.x - px) ** 2 + (b.z - pz) ** 2;
      return da - db;
    });
    return found.slice(0, 10);
  }

  attachWorld(world) {
    this.world = world;
  }
}
