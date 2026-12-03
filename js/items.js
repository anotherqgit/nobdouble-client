import { BLOCKS, BLOCKS_BY_KEY } from './blocks.js';

export const ITEMS = {};
export const WORKSTATIONS = [];
export const WORKSTATIONS_BY_ID = {};
export const CROPS_CONFIG = {};

function buildItemIconCanvas(item) {
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d');
  const col = `rgb(${item.color.join(',')})`;
  const acc = `rgb(${(item.accent || item.color).join(',')})`;

  if (item.icon === 'pickaxe') {
    ctx.fillStyle = acc;
    for (let i = 4; i < 14; i++) ctx.fillRect(i, 17 - i, 2, 2);
    ctx.fillStyle = col;
    ctx.fillRect(4, 2, 8, 2);
    ctx.fillRect(10, 3, 3, 3);
    ctx.fillRect(12, 5, 2, 4);
  } else if (item.icon === 'hoe') {
    ctx.fillStyle = acc;
    for (let i = 3; i < 14; i++) ctx.fillRect(i, 16 - i, 2, 2);
    ctx.fillStyle = col;
    ctx.fillRect(6, 2, 7, 2);
    ctx.fillRect(11, 4, 2, 3);
  } else if (item.icon === 'chisel') {
    ctx.fillStyle = acc;
    ctx.fillRect(3, 11, 4, 4);
    ctx.fillRect(5, 9, 3, 3);
    ctx.fillStyle = col;
    ctx.fillRect(7, 6, 4, 4);
    ctx.fillRect(10, 3, 3, 4);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(12, 2, 2, 2);
  } else if (item.icon === 'can') {
    ctx.fillStyle = col;
    ctx.fillRect(4, 6, 8, 7);
    ctx.fillRect(6, 4, 4, 2);
    ctx.fillRect(12, 7, 3, 2);
    ctx.fillStyle = acc;
    ctx.fillRect(2, 7, 2, 4);
    ctx.fillRect(13, 5, 2, 2);
  } else if (item.icon === 'seed') {
    ctx.fillStyle = col;
    ctx.fillRect(4, 6, 3, 4);
    ctx.fillRect(9, 4, 3, 4);
    ctx.fillRect(6, 10, 4, 4);
    ctx.fillStyle = acc;
    ctx.fillRect(5, 5, 2, 2);
    ctx.fillRect(10, 3, 2, 2);
  } else if (item.icon === 'fruit') {
    ctx.fillStyle = col;
    ctx.fillRect(4, 5, 8, 8);
    ctx.fillRect(5, 4, 6, 10);
    ctx.fillStyle = acc;
    ctx.fillRect(6, 6, 2, 2);
    ctx.fillStyle = '#48b848';
    ctx.fillRect(7, 2, 3, 2);
  } else if (item.icon === 'gear') {
    ctx.fillStyle = col;
    ctx.fillRect(4, 4, 8, 8);
    ctx.fillRect(7, 2, 2, 12);
    ctx.fillRect(2, 7, 12, 2);
    ctx.fillStyle = acc;
    ctx.fillRect(6, 6, 4, 4);
  } else if (item.icon === 'coil') {
    ctx.fillStyle = col;
    for (let y = 3; y <= 12; y += 3) ctx.fillRect(4, y, 8, 2);
    ctx.fillStyle = acc;
    ctx.fillRect(6, 2, 4, 12);
  } else if (item.icon === 'lens') {
    ctx.fillStyle = col;
    ctx.fillRect(4, 3, 8, 10);
    ctx.fillRect(3, 5, 10, 6);
    ctx.fillStyle = acc;
    ctx.fillRect(5, 5, 3, 3);
  } else if (item.icon === 'elixir') {
    ctx.fillStyle = '#dde6f0';
    ctx.fillRect(6, 2, 4, 3);
    ctx.fillStyle = col;
    ctx.fillRect(4, 5, 8, 9);
    ctx.fillStyle = acc;
    ctx.fillRect(5, 7, 6, 3);
  } else {
    ctx.fillStyle = col;
    ctx.fillRect(3, 3, 10, 10);
    ctx.fillStyle = acc;
    ctx.fillRect(6, 6, 4, 4);
  }

  return c;
}

export function loadWorkstationsData(data) {
  for (const k of Object.keys(ITEMS)) delete ITEMS[k];
  for (const k of Object.keys(WORKSTATIONS_BY_ID)) delete WORKSTATIONS_BY_ID[k];
  for (const k of Object.keys(CROPS_CONFIG)) delete CROPS_CONFIG[k];
  WORKSTATIONS.length = 0;

  for (const item of data.items || []) {
    ITEMS[item.id] = {
      ...item,
      iconCanvas: buildItemIconCanvas(item),
    };
  }

  for (const [k, c] of Object.entries(data.crops || {})) {
    CROPS_CONFIG[k] = c;
  }

  for (const ws of data.workstations || []) {
    WORKSTATIONS.push(ws);
    WORKSTATIONS_BY_ID[ws.id] = ws;
  }

  if (!ITEMS.invention_contraption) {
    ITEMS.invention_contraption = {
      id: 'invention_contraption',
      name: 'Invention Contraption',
      kind: 'invention',
      stack: 16,
      icon: 'gear',
      color: [110, 242, 255],
      accent: [48, 96, 132],
      desc: 'A custom functional invention. Place it to make it act on the nearby world.',
      iconCanvas: buildItemIconCanvas({ icon: 'gear', color: [110, 242, 255], accent: [48, 96, 132] }),
    };
  }
}

export function registerDynamicItem(itemDef) {
  ITEMS[itemDef.id] = {
    ...itemDef,
    iconCanvas: buildItemIconCanvas(itemDef),
  };
  return ITEMS[itemDef.id];
}

export class PlayerInventory {
  constructor() {
    this.slots = new Array(36).fill(null);
    this.gamemode = 'creative';
    this.seedStarterLoadout();
  }

  seedStarterLoadout() {
    const putBlock = (slot, key, count = 64) => {
      const id = BLOCKS_BY_KEY[key]?.id;
      if (id) this.slots[slot] = { kind: 'block', id, count };
    };
    const putItem = (slot, id, count = 1) => {
      if (ITEMS[id]) this.slots[slot] = { kind: 'item', id, count };
    };

    putBlock(0, 'grass', 64);
    putItem(1, 'tool_chisel', 1);
    putItem(2, 'tool_hoe', 1);
    putItem(3, 'seed_sunwheat', 16);
    putBlock(4, 'torch', 64);
    putBlock(5, 'water', 64);
    putBlock(6, 'workstation_bench', 4);
    putBlock(7, 'workstation_inventor', 2);
    putBlock(8, 'astral_forge', 2);

    // Extra starter items in backpack
    putItem(9, 'tool_pickaxe', 1);
    putItem(10, 'tool_watering_can', 1);
    putItem(11, 'seed_berry', 8);
    putItem(12, 'seed_melon', 8);
    putItem(13, 'seed_starfruit', 6);
    putItem(14, 'seed_ember_pepper', 6);
    putBlock(15, 'workstation_kiln', 2);
    putBlock(16, 'workstation_press', 2);
    putBlock(17, 'lantern', 16);
    putBlock(18, 'polyblock', 32);
    putItem(19, 'invention_contraption', 2);
  }

  getSlot(idx) {
    return this.slots[idx] || null;
  }

  setSlot(idx, entry) {
    if (idx < 0 || idx >= this.slots.length) return;
    this.slots[idx] = entry ? { ...entry } : null;
  }

  resolveEntryMeta(entry) {
    if (!entry) return null;
    if (entry.kind === 'block') {
      const b = BLOCKS[entry.id];
      if (!b) return null;
      return { name: b.name, icon: b.icon, def: b, kind: 'block' };
    }
    if (entry.kind === 'item') {
      const it = ITEMS[entry.id];
      if (!it) return null;
      return { name: it.name, icon: it.iconCanvas, def: it, kind: 'item' };
    }
    if (entry.kind === 'polyblock') {
      const bp = ITEMS[entry.id];
      return {
        name: entry.meta?.name || bp?.name || 'Polyblock Blueprint',
        icon: bp?.iconCanvas || BLOCKS_BY_KEY.polyblock?.icon,
        def: bp || BLOCKS_BY_KEY.polyblock,
        kind: 'polyblock',
      };
    }
    if (entry.kind === 'invention') {
      const inv = ITEMS[entry.id];
      return {
        name: entry.meta?.name || inv?.name || 'Invention Contraption',
        icon: inv?.iconCanvas || BLOCKS_BY_KEY.invention_core?.icon,
        def: inv || BLOCKS_BY_KEY.invention_core,
        kind: 'invention',
      };
    }
    return null;
  }

  addEntry(kind, id, count = 1, meta = null) {
    if (kind === 'block' && typeof id === 'string') {
      id = BLOCKS_BY_KEY[id]?.id ?? id;
    }
    const maxStack = kind === 'item' ? (ITEMS[id]?.stack || 64) : 64;
    let remaining = count;

    // Stack onto existing matching slot
    if (!meta && maxStack > 1) {
      for (let i = 0; i < this.slots.length && remaining > 0; i++) {
        const s = this.slots[i];
        if (s && s.kind === kind && s.id === id && !s.meta && s.count < maxStack) {
          const add = Math.min(remaining, maxStack - s.count);
          s.count += add;
          remaining -= add;
        }
      }
    }

    // Place in empty slot
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      if (!this.slots[i]) {
        const put = Math.min(remaining, maxStack);
        this.slots[i] = { kind, id, count: put, ...(meta ? { meta } : {}) };
        remaining -= put;
      }
    }

    return remaining < count;
  }

  consumeSlot(idx, amount = 1) {
    if (this.gamemode === 'creative') return true;
    const s = this.slots[idx];
    if (!s || s.count < amount) return false;
    s.count -= amount;
    if (s.count <= 0) this.slots[idx] = null;
    return true;
  }

  countOf(kind, keyOrId) {
    const targetId = kind === 'block' && typeof keyOrId === 'string'
      ? (BLOCKS_BY_KEY[keyOrId]?.id ?? -1)
      : keyOrId;
    let total = 0;
    for (const s of this.slots) {
      if (s && s.kind === kind && s.id === targetId) total += s.count;
    }
    return total;
  }

  hasIngredients(inputs) {
    if (this.gamemode === 'creative') return true;
    return inputs.every((inp) => this.countOf(inp.kind, inp.id) >= inp.count);
  }

  consumeIngredients(inputs) {
    if (this.gamemode === 'creative') return true;
    if (!this.hasIngredients(inputs)) return false;
    for (const inp of inputs) {
      const targetId = inp.kind === 'block' && typeof inp.id === 'string'
        ? (BLOCKS_BY_KEY[inp.id]?.id ?? -1)
        : inp.id;
      let left = inp.count;
      for (let i = 0; i < this.slots.length && left > 0; i++) {
        const s = this.slots[i];
        if (s && s.kind === inp.kind && s.id === targetId) {
          const take = Math.min(left, s.count);
          s.count -= take;
          left -= take;
          if (s.count <= 0) this.slots[i] = null;
        }
      }
    }
    return true;
  }
}
