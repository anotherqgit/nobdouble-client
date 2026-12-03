import { BLOCKS_BY_KEY } from './blocks.js';
import { ITEMS, CROPS_CONFIG, WORKSTATIONS_BY_ID } from './items.js';

const HELP = [
  '/help - list commands',
  '/weather <type|clear> - set weather',
  '/time <day|noon|dusk|night|midnight|set #> - set causal time',
  '/give <block_key|item_id> [count] - receive matter',
  '/tp <x> <y> <z> - teleport',
  '/setblock <x> <y> <z> <block_key> - place a block',
  '/fill <x1 y1 z1> <x2 y2 z2> <block_key> - fill a volume (max 4096)',
  '/gamemode <creative|survival> - switch mode',
  '/crop <plant <key>|grow [radius]|water [radius]> - tend crops',
  '/poly - receive polyblocks and a chisel',
  '/station <id> - open a workstation',
  '/invent - open the Inventor’s Lab',
  '/light - toggle dynamic light rendering',
  '/speed <multiplier> - movement speed multiplier',
  '/clear - clear the hotbar',
  '/pause - open the pause menu',
];

export class CommandSystem {
  constructor(ctx) {
    this.ctx = ctx;
    this.overlay = document.getElementById('chat-overlay');
    this.input = document.getElementById('chat-input');
    this.logEl = document.getElementById('chat-log');
    this.open = false;
    this.history = [];
    this.historyIndex = -1;

    this.input?.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') {
        e.preventDefault();
        this.submit();
      }
      if (e.code === 'Tab') {
        e.preventDefault();
      }
    });

    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') {
        e.preventDefault();
        this.close();
      }
      if (this.open && (e.code === 'ArrowUp' || e.code === 'ArrowDown')) {
        e.preventDefault();
        this.browse(e.code === 'ArrowUp' ? 1 : -1);
      }
    });
  }

  openChat() {
    if (this.open) return;
    this.open = true;
    this.overlay.classList.remove('hidden');
    this.input.value = '/';
    this.input.focus();
    this.input.setSelectionRange(1, 1);
    this.ctx.onOpened?.();
  }

  close() {
    this.open = false;
    this.overlay.classList.add('hidden');
    this.input.blur();
    this.ctx.onClosed?.();
  }

  browse(dir) {
    if (!this.history.length) return;
    this.historyIndex = Math.max(-1, Math.min(this.history.length - 1, this.historyIndex + dir));
    this.input.value = this.historyIndex === -1 ? '/' : this.history[this.historyIndex];
    this.input.setSelectionRange(this.input.value.length, this.input.value.length);
  }

  log(text, cls = '') {
    const line = document.createElement('div');
    line.className = `chat-line ${cls}`;
    line.textContent = text;
    this.logEl.appendChild(line);
    while (this.logEl.children.length > 8) this.logEl.firstChild.remove();
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  submit() {
    const raw = this.input.value.trim();
    this.input.value = '';
    if (!raw) {
      this.close();
      return;
    }
    this.history.unshift(raw);
    this.historyIndex = -1;
    this.log(`> ${raw}`, 'echo');
    this.execute(raw).catch((err) => this.log(`Error: ${err.message}`, 'error'));
    this.close();
  }

  async execute(raw) {
    const text = raw.startsWith('/') ? raw.slice(1) : `say ${raw}`;
    const parts = text.match(/"([^"]*)"|(\S+)/g)?.map((s) => s.replace(/^"|"$/g, '')) || [];
    const cmd = (parts.shift() || '').toLowerCase();
    const ctx = this.ctx;

    switch (cmd) {
      case 'help':
        HELP.forEach((l) => this.log(l));
        return;
      case 'say':
        this.log(parts.join(' '), 'say');
        return;
      case 'weather': {
        const key = (parts[0] || '').toLowerCase();
        if (!key) return this.log('Usage: /weather <type|clear>');
        ctx.setWeather(key);
        this.log(`Weather set to ${key}`);
        return;
      }
      case 'time': {
        const arg = (parts[0] || 'day').toLowerCase();
        const map = { day: 60, noon: 60, dusk: 100, night: 180, midnight: 180 };
        const tau = arg === 'set' ? Number(parts[1]) : map[arg];
        if (!Number.isFinite(tau)) return this.log('Usage: /time <day|night|set #>');
        ctx.setTime(tau);
        this.log(`Causal time set to τ ${tau}`);
        return;
      }
      case 'give': {
        const key = parts[0];
        const count = Math.max(1, Math.min(999, Number(parts[1]) || 1));
        if (!key) return this.log('Usage: /give <block_key|item_id> [count]');
        if (BLOCKS_BY_KEY[key]) {
          ctx.give('block', BLOCKS_BY_KEY[key].id, count);
          this.log(`Gave ${count} ${BLOCKS_BY_KEY[key].name}`);
        } else if (ITEMS[key]) {
          ctx.give('item', key, count);
          this.log(`Gave ${count} ${ITEMS[key].name}`);
        } else {
          this.log(`Unknown matter: ${key}`);
        }
        return;
      }
      case 'tp': {
        const [x, y, z] = parts.map(Number);
        if (![x, y, z].every(Number.isFinite)) return this.log('Usage: /tp <x> <y> <z>');
        ctx.teleport(x, y, z);
        this.log(`Teleported to ${x} ${y} ${z}`);
        return;
      }
      case 'setblock': {
        const [x, y, z] = parts.slice(0, 3).map(Number);
        const key = parts[3];
        if (![x, y, z].every(Number.isFinite) || !BLOCKS_BY_KEY[key]) {
          return this.log('Usage: /setblock <x> <y> <z> <block_key>');
        }
        ctx.setBlock(x, y, z, BLOCKS_BY_KEY[key].id);
        this.log(`Set ${key} at ${x} ${y} ${z}`);
        return;
      }
      case 'fill': {
        if (parts.length < 7) return this.log('Usage: /fill <x1 y1 z1> <x2 y2 z2> <block_key>');
        const nums = parts.slice(0, 6).map(Number);
        const key = parts[6];
        if (!nums.every(Number.isFinite) || !BLOCKS_BY_KEY[key]) {
          return this.log('Usage: /fill <x1 y1 z1> <x2 y2 z2> <block_key>');
        }
        const done = ctx.fill(nums, BLOCKS_BY_KEY[key].id);
        this.log(`Filled ${done} block(s) with ${key}`);
        return;
      }
      case 'gamemode':
      case 'gm': {
        const mode = (parts[0] || '').toLowerCase();
        if (!['creative', 'survival'].includes(mode)) return this.log('Usage: /gamemode <creative|survival>');
        ctx.setGamemode(mode);
        this.log(`Game mode: ${mode}`);
        return;
      }
      case 'crop': {
        const sub = (parts[0] || '').toLowerCase();
        if (sub === 'plant') {
          const key = parts[1];
          if (!CROPS_CONFIG[key]) return this.log(`Usage: /crop plant <${Object.keys(CROPS_CONFIG).join('|')}>`);
          const planted = ctx.plantCrops(key, 4);
          this.log(`Planted ${planted} ${key}`);
        } else if (sub === 'grow') {
          const radius = Math.max(1, Math.min(16, Number(parts[1]) || 6));
          const grown = ctx.growCrops(radius);
          this.log(`Accelerated ${grown} crop(s)`);
        } else if (sub === 'water') {
          const radius = Math.max(1, Math.min(12, Number(parts[1]) || 3));
          ctx.waterCrops(radius);
          this.log('Hydrated nearby farmland');
        } else {
          this.log('Usage: /crop <plant|grow|water>');
        }
        return;
      }
      case 'poly':
        ctx.give('block', BLOCKS_BY_KEY.polyblock?.id, 64);
        if (ITEMS.tool_chisel) ctx.give('item', 'tool_chisel', 1);
        this.log('Received polyblocks + Astral Chisel (B toggles carve/assemble)');
        return;
      case 'station': {
        const id = parts[0];
        if (!WORKSTATIONS_BY_ID[id]) return this.log(`Unknown station: ${id}`);
        ctx.openStation(id);
        return;
      }
      case 'invent':
        ctx.openStation('inventors_lab');
        return;
      case 'light': {
        const on = ctx.toggleLighting();
        this.log(`Dynamic lighting ${on ? 'enabled' : 'disabled'}`);
        return;
      }
      case 'speed': {
        const mult = Math.max(0.25, Math.min(6, Number(parts[0]) || 1));
        ctx.setSpeed(mult);
        this.log(`Speed multiplier: ${mult}`);
        return;
      }
      case 'clear': {
        ctx.clearHotbar();
        this.log('Hotbar cleared');
        return;
      }
      case 'pause':
        this.close();
        ctx.pause();
        return;
      default:
        this.log(`Unknown command: /${cmd}. Type /help.`);
    }
  }
}
