import { BLOCKS, BLOCKS_BY_KEY } from './blocks.js';
import { ITEMS, WORKSTATIONS_BY_ID } from './items.js';

function resolveIngredient(input) {
  if (input.kind === 'block') {
    const def = BLOCKS_BY_KEY[input.id];
    return def ? { def, name: def.name, icon: def.icon, kind: 'block' } : null;
  }
  const def = ITEMS[input.id];
  return def ? { def, name: def.name, icon: def.iconCanvas, kind: 'item' } : null;
}

export class CraftingSystem {
  constructor({ player, onClose, onNotice, onCraft, lab, onOpenForge }) {
    this.player = player;
    this.onClose = onClose;
    this.onNotice = onNotice;
    this.onCraft = onCraft;
    this.lab = lab;
    this.onOpenForge = onOpenForge;
    this.overlay = document.getElementById('station-overlay');
    this.titleEl = document.getElementById('station-title');
    this.subtitleEl = document.getElementById('station-subtitle');
    this.bodyEl = document.getElementById('station-body');
    this.closeBtn = document.getElementById('station-close');
    this.stationId = null;
    this.open = false;

    this.closeBtn?.addEventListener('click', () => this.close());
    window.addEventListener('keydown', (e) => {
      if (this.open && e.code === 'Escape') {
        e.preventDefault();
        this.close();
      }
    });
  }

  openStation(stationId) {
    const ws = WORKSTATIONS_BY_ID[stationId];
    if (!ws) return false;
    if (stationId === 'inventors_lab') {
      this.titleEl.textContent = ws.name;
      this.subtitleEl.textContent = ws.subtitle;
      this.bodyEl.innerHTML = '';
      const wrap = document.createElement('div');
      this.bodyEl.appendChild(wrap);
      this.lab.render(wrap);
      this.overlay.classList.remove('hidden');
      this.open = true;
      this.stationId = stationId;
      document.exitPointerLock?.();
      return true;
    }
    this.stationId = stationId;
    this.titleEl.textContent = ws.name;
    this.subtitleEl.textContent = ws.subtitle || 'Choose a recipe to craft';
    this.renderRecipes(ws);
    this.overlay.classList.remove('hidden');
    this.open = true;
    document.exitPointerLock?.();
    return true;
  }

  close() {
    if (!this.open) return;
    this.open = false;
    this.overlay.classList.add('hidden');
    this.bodyEl.innerHTML = '';
    this.stationId = null;
    this.onClose?.();
  }

  renderRecipes(ws) {
    this.bodyEl.innerHTML = '';
    const creative = this.player.inventory.gamemode === 'creative';
    const grid = document.createElement('div');
    grid.className = 'station-recipes';

    for (const recipe of ws.recipes || []) {
      const card = document.createElement('div');
      card.className = 'station-recipe';

      const head = document.createElement('div');
      head.className = 'station-recipe-head';
      const out = recipe.output;
      const outMeta =
        out.kind === 'block'
          ? BLOCKS_BY_KEY[out.id]
          : ITEMS[out.id];
      const outIcon = out.kind === 'block' ? outMeta?.icon : outMeta?.iconCanvas;
      if (outIcon) {
        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 16;
        c.getContext('2d').drawImage(outIcon, 0, 0);
        head.appendChild(c);
      }
      const name = document.createElement('b');
      name.textContent = `${recipe.name}${out.count > 1 ? ` x${out.count}` : ''}`;
      head.appendChild(name);
      card.appendChild(head);

      const desc = document.createElement('div');
      desc.className = 'station-recipe-desc';
      desc.textContent = recipe.desc || '';
      card.appendChild(desc);

      const inputs = document.createElement('div');
      inputs.className = 'station-inputs';
      let canCraft = true;
      for (const input of recipe.inputs || []) {
        const meta = resolveIngredient(input);
        if (!meta) {
          canCraft = false;
          continue;
        }
        const have = this.player.inventory.countOf(input.kind, input.id);
        const ok = creative || have >= input.count;
        if (!ok) canCraft = false;
        const pill = document.createElement('span');
        pill.className = `trait-pill${ok ? '' : ' missing'}`;
        if (meta.icon) {
          const c = document.createElement('canvas');
          c.width = 16;
          c.height = 16;
          c.getContext('2d').drawImage(meta.icon, 0, 0);
          pill.appendChild(c);
        }
        pill.appendChild(document.createTextNode(`${meta.name} ${have}/${input.count}`));
        inputs.appendChild(pill);
      }
      card.appendChild(inputs);

      const btn = document.createElement('button');
      btn.className = 'mc-small-btn station-craft';
      btn.textContent = 'Craft';
      btn.disabled = !canCraft && !creative;
      btn.addEventListener('click', () => this.craft(recipe));
      card.appendChild(btn);
      grid.appendChild(card);
    }

    if (!(ws.recipes || []).length) {
      const empty = document.createElement('div');
      empty.className = 'muted';
      empty.textContent = 'This station has no recipes yet.';
      grid.appendChild(empty);
    }
    this.bodyEl.appendChild(grid);
  }

  craft(recipe) {
    const outputs = Array.isArray(recipe.output) ? recipe.output : [recipe.output];
    const has = this.player.inventory.hasIngredients(recipe.inputs || []);
    if (!has && this.player.inventory.gamemode !== 'creative') {
      this.onNotice?.('Missing ingredients');
      return;
    }
    if (!this.player.inventory.consumeIngredients(recipe.inputs || [])) {
      this.onNotice?.('Missing ingredients');
      return;
    }
    let addedAll = true;
    for (const out of outputs) {
      if (!this.player.inventory.addEntry(out.kind, out.id, out.count)) addedAll = false;
    }
    if (!addedAll) this.onNotice?.('Inventory full - output dropped to hotbar space');
    this.onNotice?.(`Crafted ${recipe.name}`);
    this.onCraft?.();
    if (this.stationId) {
      const ws = WORKSTATIONS_BY_ID[this.stationId];
      if (ws) this.renderRecipes(ws);
    }
  }
}
