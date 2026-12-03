import { BLOCKS, BLOCKS_BY_KEY } from './blocks.js';
import { ITEMS, CROPS_CONFIG } from './items.js';

const TRIGGERS = [
  { id: 'interval', name: 'Clockwork Interval' },
  { id: 'player_near', name: 'Proximity Sensor' },
  { id: 'day', name: 'Sunlight Sensor' },
  { id: 'night', name: 'Starlight Sensor' },
  { id: 'rain', name: 'Rain Sensor' },
  { id: 'always', name: 'Eternal Engine' },
];

const MECHANISMS = [
  { id: 'beacon', name: 'Light Beacon', cost: { comp_aether_lens: 1, comp_copper_coil: 1 } },
  { id: 'irrigate', name: 'Irrigation Pulse', cost: { comp_iron_gear: 1, comp_copper_coil: 1 } },
  { id: 'grow', name: 'Verdant Accelerator', cost: { comp_aether_lens: 1, comp_iron_gear: 1 } },
  { id: 'harvest', name: 'Auto-Harvester', cost: { comp_iron_gear: 2, comp_copper_coil: 1 } },
  { id: 'terraform', name: 'Soil Terraformer', cost: { comp_iron_gear: 1, comp_aether_lens: 1 } },
  { id: 'bloom', name: 'Wildflower Seeder', cost: { comp_iron_gear: 1 } },
  { id: 'weather', name: 'Weather Resonator', cost: { comp_copper_coil: 2, comp_aether_lens: 1 } },
  { id: 'attract', name: 'Ferrous Attractor', cost: { comp_copper_coil: 2 } },
  { id: 'repulse', name: 'Kinetic Repulsor', cost: { comp_copper_coil: 2 } },
];

const WEATHERS = ['clear', 'overcast', 'rain', 'storm', 'snow', 'blizzard', 'sandstorm', 'aurora', 'ember_ash'];

const PREFIX = ['Aether', 'Clockwork', 'Verdant', 'Prismatic', 'Solar', 'Kinetic', 'Lunar', 'Bloom', 'Storm', 'Relic'];
const SUFFIX = ['Engine', 'Array', 'Pylon', 'Contraption', 'Loom', 'Spire', 'Cultivator', 'Resonator', 'Beacon'];

const keyOf = (x, y, z) => `${x},${y},${z}`;

export class InventionManager {
  constructor(world, callbacks = {}) {
    this.world = world;
    this.callbacks = callbacks;
    this.inventions = new Map();
    this.timer = 0;
  }

  register(x, y, z, meta) {
    this.inventions.set(keyOf(this.world.wrapX(x), y, this.world.wrapZ(z)), {
      x: this.world.wrapX(x),
      y,
      z: this.world.wrapZ(z),
      meta: { ...meta },
      cooldown: 1,
      elapsed: 0,
    });
    this.save();
  }

  removeAt(x, y, z) {
    if (this.inventions.delete(keyOf(this.world.wrapX(x), y, this.world.wrapZ(z)))) this.save();
  }

  save() {
    try {
      const data = [...this.inventions.values()].map((i) => ({ x: i.x, y: i.y, z: i.z, meta: i.meta }));
      localStorage.setItem('nobdouble_inventions', JSON.stringify(data.slice(0, 200)));
    } catch {
      /* ignore */
    }
  }

  load() {
    try {
      const raw = JSON.parse(localStorage.getItem('nobdouble_inventions') || '[]');
      for (const item of raw) {
        if (!item?.meta) continue;
        const id = this.world.getBlock(item.x, item.y, item.z);
        if (BLOCKS[id]?.key !== 'invention_core') continue;
        this.inventions.set(keyOf(item.x, item.y, item.z), {
          x: item.x,
          y: item.y,
          z: item.z,
          meta: item.meta,
          cooldown: 1,
          elapsed: 0,
        });
      }
    } catch {
      /* ignore */
    }
  }

  triggerMatches(entry, player, weather, tau) {
    const meta = entry.meta;
    const dx = this.world.shortestDelta(entry.x, player.pos.x, this.world.sizeX);
    const dz = this.world.shortestDelta(entry.z, player.pos.z, this.world.sizeZ);
    const dist = Math.hypot(dx, dz);
    const phase = (tau % 240) / 240;
    switch (meta.trigger) {
      case 'player_near':
        return dist <= (meta.radius || 4);
      case 'day':
        return phase < 0.5 && phase > 0.1;
      case 'night':
        return phase >= 0.55;
      case 'rain':
        return weather === 'rain' || weather === 'storm';
      case 'always':
        return true;
      case 'interval':
      default:
        return true;
    }
  }

  update(dt, player, weather, crops, lighting, tau) {
    this.timer += dt;
    if (this.timer < 0.5) return;
    const tick = this.timer;
    this.timer = 0;

    for (const entry of this.inventions.values()) {
      const id = this.world.getBlock(entry.x, entry.y, entry.z);
      if (BLOCKS[id]?.key !== 'invention_core') {
        this.inventions.delete(keyOf(entry.x, entry.y, entry.z));
        continue;
      }
      const dx = this.world.shortestDelta(entry.x, player.pos.x, this.world.sizeX);
      const dz = this.world.shortestDelta(entry.z, player.pos.z, this.world.sizeZ);
      if (dx * dx + dz * dz > 96 * 96) continue;

      entry.elapsed += tick;
      entry.cooldown -= tick;
      if (entry.cooldown > 0) continue;
      if (!this.triggerMatches(entry, player, weather, tau)) continue;

      const meta = entry.meta;
      const interval = meta.trigger === 'interval' ? Math.max(2, meta.interval || 5) : 4;
      entry.cooldown = interval;
      this.activate(entry, player, weather, crops, lighting);
    }
  }

  activate(entry, player, weather, crops, lighting) {
    const meta = entry.meta;
    const radius = meta.radius || 4;
    const power = meta.power || 2;
    const { x, y, z } = entry;
    const color = parseInt((meta.color || '#7effd4').replace('#', ''), 16) || 0x7effd4;

    switch (meta.mechanism) {
      case 'beacon':
        lighting?.addTemporary(x, y + 1, z, color, 1.2 + power * 0.5, 1.6);
        break;
      case 'irrigate':
        crops?.hydrateArea(x, y, z, radius);
        this.callbacks.onPulse?.(x, y, z, 0x5cc8ff);
        break;
      case 'grow': {
        const grown = crops?.growNear(x, y, z, radius, 3 + power * 2) || 0;
        if (grown > 0) this.callbacks.onNotice?.(`Verdant accelerator nurtured ${grown} crop(s)`);
        break;
      }
      case 'harvest': {
        let harvested = 0;
        for (const [idx] of this.world.crops.entries()) {
          const [cx, cy, cz] = this.world.unpackIndex(idx);
          if (Math.abs(this.world.shortestDelta(cx, x, this.world.sizeX)) > radius) continue;
          if (Math.abs(this.world.shortestDelta(cz, z, this.world.sizeZ)) > radius) continue;
          const drops = crops?.harvestAt(cx, cy, cz);
          if (drops) {
            harvested++;
            for (const drop of drops) player.inventory.addEntry(drop.kind, drop.id, drop.count);
          }
        }
        if (harvested > 0) {
          this.callbacks.onNotice?.(`Auto-harvester gathered ${harvested} ripe crop(s)`);
          this.callbacks.onInventoryChanged?.();
        }
        break;
      }
      case 'terraform': {
        const idBarren = this.world.idOf('barren_dirt');
        const idArid = this.world.idOf('arid_stone');
        const idGrass = this.world.idOf('grass');
        let changed = 0;
        for (let dz = -radius; dz <= radius && changed < 12; dz++) {
          for (let dx = -radius; dx <= radius && changed < 12; dx++) {
            const tx = this.world.wrapX(x + dx);
            const tz = this.world.wrapZ(z + dz);
            for (let ty = y + 3; ty >= y - 3; ty--) {
              const id = this.world.getBlock(tx, ty, tz);
              if (id === idBarren || id === idArid) {
                if (this.world.getBlock(tx, ty + 1, tz) === 0 && this.world.setBlock(tx, ty, tz, idGrass)) {
                  this.callbacks.onBlockChanged?.(tx, ty, tz, idGrass);
                  changed++;
                }
                break;
              }
              if (BLOCKS[id]?.solid && id !== idGrass) break;
            }
          }
        }
        if (changed > 0) this.callbacks.onNotice?.('Soil terraformer reclaimed barren ground');
        break;
      }
      case 'bloom': {
        const idGrass = this.world.idOf('grass');
        const flowers = ['dandelion', 'crimson_rose', 'azure_flower'].map((k) => this.world.idOf(k));
        let planted = 0;
        for (let i = 0; i < 5; i++) {
          const tx = this.world.wrapX(x + Math.floor((Math.random() - 0.5) * radius * 2));
          const tz = this.world.wrapZ(z + Math.floor((Math.random() - 0.5) * radius * 2));
          for (let ty = y + 2; ty >= y - 2; ty--) {
            if (this.world.getBlock(tx, ty, tz) === idGrass && this.world.getBlock(tx, ty + 1, tz) === 0) {
              const fid = flowers[Math.floor(Math.random() * flowers.length)];
              if (this.world.setBlock(tx, ty + 1, tz, fid)) {
                this.callbacks.onBlockChanged?.(tx, ty + 1, tz, fid);
                planted++;
              }
              break;
            }
          }
        }
        if (planted > 0) this.callbacks.onNotice?.('Wildflower seeder scattered blossoms');
        break;
      }
      case 'weather': {
        const target = meta.weather || 'clear';
        if (weather !== target) {
          this.callbacks.onWeather?.(target);
          this.callbacks.onNotice?.(`Weather resonator invoked ${target}`);
        }
        break;
      }
      case 'attract':
        this.world.advanceCausalStepLocal(x, y, z, player.pos);
        this.callbacks.onPulse?.(x, y, z, 0xff8a4a);
        break;
      case 'repulse':
        this.repulse(x, y, z, radius, power);
        this.callbacks.onPulse?.(x, y, z, 0x8ad4ff);
        break;
      default:
        break;
    }
  }

  repulse(x, y, z, radius, power) {
    const air = 0;
    for (let dy = -2; dy <= 2; dy++) {
      for (let dz = -radius; dz <= radius; dz++) {
        for (let dx = -radius; dx <= radius; dx++) {
          const sx = this.world.wrapX(x + dx);
          const sy = y + dy;
          const sz = this.world.wrapZ(z + dz);
          if (sy < 2 || sy >= this.world.sizeY - 1) continue;
          const id = this.world.getBlock(sx, sy, sz);
          if (id === air || !BLOCKS[id]?.loose) continue;
          const dirx = Math.sign(dx);
          const dirz = Math.sign(dz);
          const tx = this.world.wrapX(sx + dirx);
          const tz = this.world.wrapZ(sz + dirz);
          if (this.world.getBlock(tx, sy, tz) !== air) continue;
          this.world.setBlock(sx, sy, sz, air);
          this.world.setBlock(tx, sy, tz, id);
          this.callbacks.onBlockChanged?.(sx, sy, sz, air);
          this.callbacks.onBlockChanged?.(tx, sy, tz, id);
          if (Math.random() < 0.4 / power) return;
        }
      }
    }
  }
}

export class InventionLab {
  constructor({ player, onCraft, onNotice, onClose }) {
    this.player = player;
    this.onCraft = onCraft;
    this.onNotice = onNotice;
    this.onClose = onClose;
    this.trigger = 'interval';
    this.mechanism = 'beacon';
    this.radius = 4;
    this.power = 2;
    this.interval = 6;
    this.weather = 'clear';
    this.color = '#7effd4';
    this.name = '';
  }

  render(container) {
    const mechanism = MECHANISMS.find((m) => m.id === this.mechanism);
    container.innerHTML = `
      <div class="lab">
        <h3>Inventor's Contraption Lab</h3>
        <p class="muted">Compose a trigger, a mechanism, and tuning dials. Every combination is a new world-changing invention.</p>
        <div class="lab-grid">
          <label>Trigger
            <select id="lab-trigger">${TRIGGERS.map((t) => `<option value="${t.id}"${t.id === this.trigger ? ' selected' : ''}>${t.name}</option>`).join('')}</select>
          </label>
          <label>Mechanism
            <select id="lab-mechanism">${MECHANISMS.map((m) => `<option value="${m.id}"${m.id === this.mechanism ? ' selected' : ''}>${m.name}</option>`).join('')}</select>
          </label>
        </div>
        <div class="lab-grid">
          <label>Radius <span id="lab-radius-val">${this.radius}</span>
            <input id="lab-radius" type="range" min="2" max="9" value="${this.radius}" />
          </label>
          <label>Power <span id="lab-power-val">${this.power}</span>
            <input id="lab-power" type="range" min="1" max="4" value="${this.power}" />
          </label>
          <label>Interval <span id="lab-interval-val">${this.interval}s</span>
            <input id="lab-interval" type="range" min="2" max="20" value="${this.interval}" />
          </label>
          <label>Weather Output
            <select id="lab-weather">${WEATHERS.map((w) => `<option value="${w}"${w === this.weather ? ' selected' : ''}>${w.replace('_', ' ')}</option>`).join('')}</select>
          </label>
        </div>
        <div class="lab-grid">
          <label>Glow / Mark Color <input id="lab-color" type="color" value="${this.color}" /></label>
          <label class="lab-name">Invention Name
            <div class="forge-inline">
              <input id="lab-name" type="text" maxlength="40" placeholder="Name your contraption..." value="${this.name.replace(/"/g, '&quot;')}" />
              <button id="lab-inspire" class="mc-small-btn" type="button">Inspire</button>
            </div>
          </label>
        </div>
        <div class="lab-cost" id="lab-cost"></div>
        <button id="lab-forge" class="mc-btn lab-forge" type="button">Assemble Invention</button>
      </div>
    `;

    const refreshCost = () => {
      const mech = MECHANISMS.find((m) => m.id === this.mechanism);
      const parts = Object.entries(mech?.cost || {}).map(([id, count]) => {
        const item = ITEMS[id];
        const have = this.player.inventory.countOf('item', id);
        const ok = this.player.inventory.gamemode === 'creative' || have >= count;
        return `<span class="trait-pill ${ok ? '' : 'missing'}">${item?.name || id} x${count} (${have})</span>`;
      });
      const costEl = container.querySelector('#lab-cost');
      costEl.innerHTML = `Components: ${parts.join(' ') || 'none'}`;
      container.querySelectorAll('.lab-grid input, .lab-grid select').forEach((el) => {
        el.disabled = false;
      });
    };

    container.querySelector('#lab-trigger').addEventListener('change', (e) => {
      this.trigger = e.target.value;
    });
    container.querySelector('#lab-mechanism').addEventListener('change', (e) => {
      this.mechanism = e.target.value;
      refreshCost();
    });
    container.querySelector('#lab-radius').addEventListener('input', (e) => {
      this.radius = Number(e.target.value);
      container.querySelector('#lab-radius-val').textContent = String(this.radius);
    });
    container.querySelector('#lab-power').addEventListener('input', (e) => {
      this.power = Number(e.target.value);
      container.querySelector('#lab-power-val').textContent = String(this.power);
    });
    container.querySelector('#lab-interval').addEventListener('input', (e) => {
      this.interval = Number(e.target.value);
      container.querySelector('#lab-interval-val').textContent = `${this.interval}s`;
    });
    container.querySelector('#lab-weather').addEventListener('change', (e) => {
      this.weather = e.target.value;
    });
    container.querySelector('#lab-color').addEventListener('input', (e) => {
      this.color = e.target.value;
    });
    container.querySelector('#lab-name').addEventListener('input', (e) => {
      this.name = e.target.value;
    });
    container.querySelector('#lab-inspire').addEventListener('click', () => {
      const current = MECHANISMS.find((m) => m.id === this.mechanism);
      this.name = `${PREFIX[Math.floor(Math.random() * PREFIX.length)]} ${
        current?.name.split(' ')[0] || 'Contraption'
      } ${SUFFIX[Math.floor(Math.random() * SUFFIX.length)]}`;
      container.querySelector('#lab-name').value = this.name;
    });
    container.querySelector('#lab-forge').addEventListener('click', () => this.craft());
    refreshCost();
    void mechanism;
  }

  refreshCost(container) {
    const mech = MECHANISMS.find((m) => m.id === this.mechanism);
    const costEl = container?.querySelector('#lab-cost');
    if (!costEl) return;
    const parts = Object.entries(mech?.cost || {}).map(([id, count]) => {
      const item = ITEMS[id];
      const have = this.player.inventory.countOf('item', id);
      return `<span class="trait-pill ${have >= count ? '' : 'missing'}">${item?.name || id} x${count} (${have})</span>`;
    });
    costEl.innerHTML = `Components: ${parts.join(' ') || 'none'}`;
  }

  craft() {
    const mech = MECHANISMS.find((m) => m.id === this.mechanism);
    const cost = Object.entries(mech?.cost || {}).map(([id, count]) => ({ kind: 'item', id, count }));
    if (!this.player.inventory.hasIngredients(cost)) {
      this.onNotice?.('Missing invention components');
      return;
    }
    this.player.inventory.consumeIngredients(cost);
    const name =
      (this.name || '').trim() ||
      `${PREFIX[Math.floor(Math.random() * PREFIX.length)]} ${mech?.name || 'Contraption'} ${
        SUFFIX[Math.floor(Math.random() * SUFFIX.length)]
      }`;
    const meta = {
      name: name.slice(0, 40),
      trigger: this.trigger,
      mechanism: this.mechanism,
      radius: this.radius,
      power: this.power,
      interval: this.interval,
      weather: this.weather,
      color: this.color,
    };
    const added = this.player.inventory.addEntry('invention', 'invention_contraption', 1, meta);
    if (!added) {
      this.onNotice?.('Inventory full');
      return;
    }
    this.onNotice?.(`Assembled "${meta.name}" - place it in the world`);
    this.name = '';
    this.onCraft?.();
  }
}

export function cropList() {
  return Object.entries(CROPS_CONFIG).map(([key, cfg]) => ({ key, ...cfg }));
}

export function resolveItem(id) {
  return ITEMS[id] || null;
}

export function resolveBlock(key) {
  return BLOCKS_BY_KEY[key] || null;
}

export function blockIdOf(key) {
  return BLOCKS_BY_KEY[key]?.id ?? 0;
}

export function itemName(id) {
  return ITEMS[id]?.name || id;
}

export { TRIGGERS, MECHANISMS, WEATHERS };
