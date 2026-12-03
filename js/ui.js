import {
  BLOCKS,
  HOTBAR_BLOCKS,
  REACTIONS,
  allocateNextLocalId,
  buildPreviewCanvas,
  registerDiscoveredMatter,
  suggestForgedSpec,
} from './blocks.js';
import { ITEMS } from './items.js';

function rgbToHex(rgb) {
  return (
    '#' +
    rgb
      .map((c) => Math.max(0, Math.min(255, Math.round(c))).toString(16).padStart(2, '0'))
      .join('')
  );
}

function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return [120, 140, 210];
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

export class UIManager {
  constructor(callbacks = {}) {
    this.callbacks = callbacks;

    this.hotbarEl = document.getElementById('hotbar');
    this.debugEl = document.getElementById('debug-overlay');
    this.netStatusEl = document.getElementById('net-status');
    this.causalClockEl = document.getElementById('causal-clock');
    this.weatherTagEl = document.getElementById('weather-tag');
    this.inspectorEl = document.getElementById('block-inspector');
    this.reactionFeedEl = document.getElementById('reaction-feed');

    this.invOverlayEl = document.getElementById('inventory-overlay');
    this.invBodyEl = document.querySelector('.inv-body');
    this.invGridEl = document.getElementById('inv-grid');
    this.invRecipesEl = document.getElementById('inv-recipes');
    this.invForgeEl = document.getElementById('inv-forge');
    this.invDetailsEl = document.getElementById('inv-details');
    this.invSearchEl = document.getElementById('inv-search');
    this.invActiveSlotEl = document.getElementById('inv-active-slot');

    // Forge controls
    this.forgeSlotsEl = document.getElementById('forge-slots');
    this.forgePreviewCanvas = document.getElementById('forge-preview-canvas');
    this.forgeNameEl = document.getElementById('forge-name');
    this.forgeInspireBtn = document.getElementById('forge-inspire-btn');
    this.forgeFormEl = document.getElementById('forge-form');
    this.forgePatternEl = document.getElementById('forge-pattern');
    this.forgeBaseColorEl = document.getElementById('forge-base-color');
    this.forgeAccentColorEl = document.getElementById('forge-accent-color');
    this.forgePolarityEl = document.getElementById('forge-polarity');
    this.forgePolarityValEl = document.getElementById('forge-polarity-val');
    this.forgeStatsEl = document.getElementById('forge-stats');
    this.forgeClearBtn = document.getElementById('forge-clear-btn');
    this.forgeCraftBtn = document.getElementById('forge-craft-btn');

    this.forgeIngredients = [null, null, null, null];
    this.debugVisible = false;
    this.inventoryOpen = false;
    this.activeCategory = 'all';
    this.playerRef = null;
    this.reactionMessage = '';
    this.reactionFade = 0;

    this.bindEvents();
  }

  attachPlayer(player) {
    this.playerRef = player;
    this.buildHotbar();
    this.renderInventory();
    this.renderForgeSlots();
    this.updateForgePreview();
  }

  bindEvents() {
    window.addEventListener('keydown', (e) => {
      if (e.code === 'F3') {
        e.preventDefault();
        this.debugVisible = !this.debugVisible;
        this.debugEl.classList.toggle('hidden', !this.debugVisible);
      } else if (e.code === 'Escape' && this.inventoryOpen) {
        this.setInventoryOpen(false);
      }
    });

    document.getElementById('close-inv-btn')?.addEventListener('click', () => {
      this.setInventoryOpen(false);
      document.body.requestPointerLock();
    });

    document.querySelectorAll('.inv-tab').forEach((tab) => {
      tab.addEventListener('click', () => {
        this.selectCategoryTab(tab.dataset.cat);
      });
    });

    this.invSearchEl?.addEventListener('input', () => this.renderInventory());

    // Forge controls
    this.forgeInspireBtn?.addEventListener('click', () => {
      const ingDefs = this.forgeIngredients.map((id) => (id ? BLOCKS[id] : null));
      const spec = suggestForgedSpec(ingDefs);
      this.forgeNameEl.value = spec.name;
      this.forgeBaseColorEl.value = rgbToHex(spec.base);
      this.forgeAccentColorEl.value = rgbToHex(spec.accent);
      this.forgePatternEl.value = spec.pattern;
      this.forgePolarityEl.value = String(spec.polarity);
      this.forgePolarityValEl.textContent = String(spec.polarity);
      this.updateForgePreview();
    });

    [this.forgeFormEl, this.forgePatternEl, this.forgeBaseColorEl, this.forgeAccentColorEl, this.forgePolarityEl]
      .forEach((el) => {
        el?.addEventListener('input', () => {
          this.forgePolarityValEl.textContent = this.forgePolarityEl.value;
          if (this.forgeFormEl.value === 'flora' && !this.forgePatternEl.value.startsWith('plant_')) {
            this.forgePatternEl.value = 'plant_flower';
          } else if (this.forgeFormEl.value === 'glass' && this.forgePatternEl.value.startsWith('plant_')) {
            this.forgePatternEl.value = 'glass';
          }
          this.updateForgePreview();
        });
      });

    this.forgeClearBtn?.addEventListener('click', () => {
      this.forgeIngredients = [null, null, null, null];
      this.forgeNameEl.value = '';
      this.renderForgeSlots();
      this.updateForgePreview();
    });

    this.forgeCraftBtn?.addEventListener('click', () => {
      this.craftForgedThing();
    });
  }

  selectCategoryTab(cat) {
    document.querySelectorAll('.inv-tab').forEach((t) => {
      t.classList.toggle('active', t.dataset.cat === cat);
    });
    this.activeCategory = cat;
    this.renderInventory();
  }

  setInventoryOpen(open, initialTab = null) {
    this.inventoryOpen = open;
    this.invOverlayEl.classList.toggle('hidden', !open);
    if (open) {
      if (document.pointerLockElement === document.body) {
        document.exitPointerLock();
      }
      if (initialTab) {
        this.selectCategoryTab(initialTab);
      }
      this.invActiveSlotEl.textContent = String((this.playerRef?.selectedSlot ?? 0) + 1);
      this.renderInventory();
    } else if (document.pointerLockElement !== document.body) {
      document.body.requestPointerLock?.();
    }
  }

  toggleInventory(preferredTab = null) {
    if (this.inventoryOpen && preferredTab && this.activeCategory !== preferredTab) {
      this.selectCategoryTab(preferredTab);
      return;
    }
    const next = !this.inventoryOpen;
    this.setInventoryOpen(next, preferredTab);
    if (!next) {
      document.body.requestPointerLock();
    }
  }

  announceMessage(text, duration = 220) {
    if (!text) return;
    this.reactionMessage = text;
    this.reactionFade = duration;
  }

  announceReactions(names) {
    if (!names || names.length === 0) return;
    this.announceMessage(`⚡ Reaction: ${names.join(' • ')}`, 200);
  }

  announceNewUncreated(blockDef) {
    if (!blockDef) return;
    this.announceMessage(`✨ UNCREATED MATTER FORGED: ${blockDef.name}!`, 280);
    this.buildHotbar();
    if (this.inventoryOpen) this.renderInventory();
  }

  buildHotbar() {
    this.hotbarEl.innerHTML = '';
    const inventory = this.playerRef?.inventory;
    for (let index = 0; index < 9; index++) {
      const slot = document.createElement('div');
      slot.className = 'hotbar-slot';
      slot.addEventListener('click', () => {
        if (this.playerRef) {
          this.playerRef.selectedSlot = index;
          this.invActiveSlotEl.textContent = String(index + 1);
          this.buildHotbar();
        }
      });

      const num = document.createElement('span');
      num.className = 'slot-num';
      num.textContent = String(index + 1);
      slot.appendChild(num);

      const meta = inventory?.resolveEntryMeta(inventory.getSlot(index));
      const icon = meta?.icon;
      if (icon) {
        const iconClone = document.createElement('canvas');
        iconClone.width = 16;
        iconClone.height = 16;
        iconClone.getContext('2d').drawImage(icon, 0, 0);
        slot.appendChild(iconClone);
      }
      const entry = inventory?.getSlot(index);
      if (entry && entry.count > 1) {
        const count = document.createElement('span');
        count.className = 'slot-count';
        count.textContent = String(entry.count);
        slot.appendChild(count);
      }
      const tool = meta?.def?.tool_type;
      if (tool) {
        slot.dataset.tool = tool;
        const badge = document.createElement('span');
        badge.className = 'slot-tool';
        badge.textContent = tool === 'chisel' ? '⛏' : tool === 'hoe' ? '⌇' : tool === 'watering_can' ? '≈' : '⚒';
        slot.appendChild(badge);
      }

      this.hotbarEl.appendChild(slot);
    }
  }

  renderForgeSlots() {
    if (!this.forgeSlotsEl) return;
    this.forgeSlotsEl.innerHTML = '';
    this.forgeIngredients.forEach((blockId, idx) => {
      const slot = document.createElement('div');
      const block = blockId ? BLOCKS[blockId] : null;
      slot.className = `forge-slot${block ? ' filled' : ''}`;
      if (block?.icon) {
        const c = document.createElement('canvas');
        c.width = 16;
        c.height = 16;
        c.getContext('2d').drawImage(block.icon, 0, 0);
        slot.appendChild(c);
        const s = document.createElement('span');
        s.textContent = block.name;
        slot.appendChild(s);
      } else {
        const s = document.createElement('span');
        s.textContent = `Slot ${idx + 1}`;
        slot.appendChild(s);
      }
      slot.addEventListener('click', () => {
        if (this.forgeIngredients[idx] !== null) {
          this.forgeIngredients[idx] = null;
          this.onIngredientsChanged();
        }
      });
      this.forgeSlotsEl.appendChild(slot);
    });
  }

  addIngredientToForge(blockId) {
    const emptyIdx = this.forgeIngredients.findIndex((x) => x === null);
    const targetIdx = emptyIdx !== -1 ? emptyIdx : 0;
    this.forgeIngredients[targetIdx] = blockId;
    this.onIngredientsChanged();
  }

  onIngredientsChanged() {
    this.renderForgeSlots();
    const ingDefs = this.forgeIngredients.map((id) => (id ? BLOCKS[id] : null));
    const spec = suggestForgedSpec(ingDefs);
    if (!this.forgeNameEl.value.trim() || this.forgeNameEl.dataset.auto === 'true') {
      this.forgeNameEl.value = spec.name;
      this.forgeNameEl.dataset.auto = 'true';
    }
    this.forgeBaseColorEl.value = rgbToHex(spec.base);
    this.forgeAccentColorEl.value = rgbToHex(spec.accent);
    if (this.forgeFormEl.value !== 'flora') {
      this.forgePatternEl.value = spec.pattern;
    }
    this.forgePolarityEl.value = String(spec.polarity);
    this.forgePolarityValEl.textContent = String(spec.polarity);
    this.updateForgePreview();
  }

  updateForgePreview() {
    if (!this.forgePreviewCanvas) return;
    const form = this.forgeFormEl.value;
    const pattern = this.forgePatternEl.value;
    const base = hexToRgb(this.forgeBaseColorEl.value);
    const accent = hexToRgb(this.forgeAccentColorEl.value);
    const isTransparent = form === 'glass';
    buildPreviewCanvas(
      { pattern, base, accent, variance: 16, opacity: isTransparent ? 0.58 : 1.0 },
      this.forgePreviewCanvas,
      isTransparent
    );

    const ingDefs = this.forgeIngredients.map((id) => (id ? BLOCKS[id] : null)).filter(Boolean);
    const spec = suggestForgedSpec(ingDefs);
    const formLabel =
      form === 'luminous' ? 'Luminous Glow' :
      form === 'glass' ? 'Translucent Glass' :
      form === 'flora' ? 'Walk-Through Flora' :
      form === 'emitter' ? 'Kinetic Emitter' : 'Solid Relic';
    this.forgeStatsEl.textContent =
      `${formLabel} • Mass ~${spec.mass} • Polarity ${this.forgePolarityEl.value} • ${ingDefs.length} ingredient(s)`;
  }

  craftForgedThing() {
    const ingIds = this.forgeIngredients.filter((id) => id !== null);
    const ingDefs = ingIds.map((id) => BLOCKS[id]).filter(Boolean);
    const fallbackSpec = suggestForgedSpec(ingDefs);

    const name = (this.forgeNameEl.value || fallbackSpec.name).trim().slice(0, 42);
    const form = this.forgeFormEl.value;
    const pattern = this.forgePatternEl.value;
    const baseColor = hexToRgb(this.forgeBaseColorEl.value);
    const accentColor = hexToRgb(this.forgeAccentColorEl.value);
    const polarity = parseInt(this.forgePolarityEl.value, 10) || 0;
    const luminous = form === 'luminous';
    const transparent = form === 'glass';

    const payload = {
      name,
      ingredients: ingIds,
      pattern,
      base_color: baseColor,
      accent_color: accentColor,
      form,
      polarity,
      luminous,
      transparent,
    };

    if (this.callbacks.onForgeUncreated) {
      const created = this.callbacks.onForgeUncreated(payload, () => {
        // Offline local creation handler
        const newId = allocateNextLocalId();
        if (!newId) {
          this.announceMessage('Codex capacity reached (max 250 matter types)!', 200);
          return null;
        }
        const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const key = `forged_${newId}_${slug}`;
        const isFlora = form === 'flora';
        const newBlockDef = {
          id: newId,
          key,
          name,
          category: 'discovered',
          solid: !isFlora,
          fluid: false,
          transparent: transparent || isFlora,
          cross_plant: isFlora,
          luminous,
          mass: fallbackSpec.mass,
          polarity,
          ferrous: fallbackSpec.ferrous,
          loose: false,
          anchored: false,
          synthesis_tag: 'cosmic',
          reactivity: 2,
          in_creative: true,
          discovered: true,
          texture: {
            pattern,
            base: baseColor,
            accent: accentColor,
            variance: 16,
            opacity: transparent && !isFlora ? 0.58 : undefined,
          },
        };
        const ingNames = ingDefs.map((d) => d.name).join(' + ') || 'Astral Essence';
        const rxDef = {
          id: `forged_${key}`,
          name: `Forged ${name}`,
          reactant_a: ingDefs[0]?.key || 'astral_forge',
          reactant_b: ingDefs[1]?.key || 'quartz_ore',
          catalyst: 'astral_forge',
          product_a: key,
          product_b: 'air',
          formula: `${ingNames} -> ${name} [FORGED]`,
          emergent: true,
        };
        const reg = registerDiscoveredMatter(newBlockDef, rxDef);
        if (this.playerRef) {
          this.playerRef.inventory.setSlot(this.playerRef.selectedSlot, { kind: 'block', id: reg.id, count: 64 });
        }
        this.announceNewUncreated(reg);
        return reg;
      });
      if (created) {
        this.forgeNameEl.dataset.auto = 'true';
      }
    }
  }

  renderInventory() {
    const query = (this.invSearchEl?.value || '').trim().toLowerCase();
    const isRecipesTab = this.activeCategory === 'recipes';
    const isForgeTab = this.activeCategory === 'forge';

    this.invBodyEl?.classList.toggle('forge-mode', isForgeTab);
    this.invGridEl.classList.toggle('hidden', isRecipesTab);
    this.invRecipesEl.classList.toggle('hidden', !isRecipesTab);
    this.invForgeEl?.classList.toggle('hidden', !isForgeTab);
    this.invDetailsEl.classList.toggle('hidden', isForgeTab);

    if (isForgeTab) {
      this.renderForgeSlots();
      this.updateForgePreview();
    }

    if (isRecipesTab) {
      this.invRecipesEl.innerHTML = '';
      REACTIONS.filter(
        (r) =>
          !query ||
          r.name.toLowerCase().includes(query) ||
          r.formula.toLowerCase().includes(query)
      ).forEach((r) => {
        const card = document.createElement('div');
        card.className = `recipe-card${r.emergent ? ' emergent' : ''}`;
        card.innerHTML = `
          <b>${r.name} ${r.emergent ? '✨ [UNCREATED]' : ''}</b>
          <div>${r.formula}</div>
          <div style="color:#9aa5b1;font-size:0.7rem;margin-top:3px;">
            Catalyst: ${r.catalyst ? r.catalyst : 'None (Direct Adjacency)'}
          </div>
        `;
        this.invRecipesEl.appendChild(card);
      });
      return;
    }

    this.invGridEl.innerHTML = '';
    const allBlocks = Object.values(BLOCKS).filter((b) => b.in_creative !== false && b.id !== 0);

    allBlocks
      .filter((b) => {
        if (!isForgeTab && this.activeCategory !== 'all' && b.category !== this.activeCategory) return false;
        if (query && !b.name.toLowerCase().includes(query) && !b.key.toLowerCase().includes(query)) {
          return false;
        }
        return true;
      })
      .forEach((b) => {
        const card = document.createElement('div');
        card.className = `inv-item${b.discovered ? ' discovered-item' : ''}`;

        if (b.icon) {
          const c = document.createElement('canvas');
          c.width = 16;
          c.height = 16;
          c.getContext('2d').drawImage(b.icon, 0, 0);
          card.appendChild(c);
        }

        const label = document.createElement('span');
        label.textContent = b.name;
        card.appendChild(label);

        card.addEventListener('mouseenter', () => {
          if (!isForgeTab) this.inspectBlockDef(b);
        });
        card.addEventListener('click', () => {
          if (isForgeTab) {
            this.addIngredientToForge(b.id);
          } else {
            this.inspectBlockDef(b);
            if (this.playerRef?.inventory) {
              this.playerRef.inventory.setSlot(this.playerRef.selectedSlot, {
                kind: 'block',
                id: b.id,
                count: 64,
              });
              this.buildHotbar();
            }
          }
        });

        this.invGridEl.appendChild(card);
      });

    if (this.activeCategory === 'items' || this.activeCategory === 'all') {
      const items = Object.values(ITEMS).filter((it) => it.kind !== 'invention');
      items
        .filter((it) => !query || it.name.toLowerCase().includes(query) || it.id.includes(query))
        .forEach((it) => {
          const card = document.createElement('div');
          card.className = 'inv-item';
          if (it.iconCanvas) {
            const c = document.createElement('canvas');
            c.width = 16;
            c.height = 16;
            c.getContext('2d').drawImage(it.iconCanvas, 0, 0);
            card.appendChild(c);
          }
          const label = document.createElement('span');
          label.textContent = it.name;
          card.appendChild(label);
          card.addEventListener('mouseenter', () => this.inspectItemDef(it));
          card.addEventListener('click', () => {
            if (this.playerRef?.inventory) {
              const count = it.kind === 'tool' ? 1 : 16;
              this.playerRef.inventory.setSlot(this.playerRef.selectedSlot, {
                kind: 'item',
                id: it.id,
                count,
              });
              this.buildHotbar();
            }
          });
          this.invGridEl.appendChild(card);
        });
    }
  }

  inspectItemDef(it) {
    this.invDetailsEl.innerHTML = `
      <h3>${it.name}</h3>
      <div>
        <span class="trait-pill">${it.kind}</span>
        ${it.tool_type ? `<span class="trait-pill">Tool: ${it.tool_type}</span>` : ''}
        ${it.crop_key ? `<span class="trait-pill">Crop: ${it.crop_key}</span>` : ''}
        ${it.hunger ? `<span class="trait-pill">Hunger +${it.hunger}</span>` : ''}
        ${it.weather_effect ? `<span class="trait-pill">Weather: ${it.weather_effect}</span>` : ''}
      </div>
      <p style="margin-top:10px">${it.desc || ''}</p>
      <p class="muted" style="margin-top:8px">Click to equip into hotbar slot.</p>
    `;
  }

  inspectBlockDef(b) {
    const traits = [
      `ID #${b.id}`,
      `Category: ${b.category}`,
      `Mass: ${b.mass}`,
    ];
    if (b.discovered) traits.push('✨ Uncreated Creation');
    if (b.luminous) traits.push('Luminous');
    if (b.polarity > 0) traits.push(`Pull +${b.polarity}`);
    if (b.polarity < 0) traits.push(`Push ${b.polarity}`);
    if (b.ferrous) traits.push('Ferrous');
    if (b.loose) traits.push('Loose');
    if (b.anchored) traits.push('Anchored');
    if (b.cross_plant) traits.push('Flora');
    if (b.synthesis_tag) traits.push(`Tag: ${b.synthesis_tag}`);

    const related = REACTIONS.filter(
      (r) =>
        r.reactant_a === b.key ||
        r.reactant_b === b.key ||
        r.catalyst === b.key ||
        r.product_a === b.key ||
        r.product_b === b.key
    );

    const rxHtml = related.length
      ? related.map((r) => `<div class="rx-box"><b>${r.name}</b><br>${r.formula}</div>`).join('')
      : `<div class="rx-box">Combine in the Astral Forge [G] or place adjacent to reactive matter!</div>`;

    this.invDetailsEl.innerHTML = `
      <h3>${b.name}</h3>
      <div>${traits.map((t) => `<span class="trait-pill">${t}</span>`).join('')}</div>
      <div style="margin-top:10px;font-weight:bold;color:#ffff77;">Reactions (${related.length}):</div>
      ${rxHtml}
    `;
  }

  setConnectionStatus(isOnline, playerId = null) {
    if (isOnline) {
      this.netStatusEl.className = 'online';
      this.netStatusEl.textContent = `Rust Living Server (#${playerId ?? '?'})`;
    } else {
      this.netStatusEl.className = 'offline';
      this.netStatusEl.textContent = 'Offline Living World';
    }
  }

  getEpochLabel(tau) {
    const phase = (tau % 240) / 240;
    if (phase < 0.12) return 'Sun Rising (Dawn)';
    if (phase < 0.5) return 'Sun Ruling Day';
    if (phase < 0.62) return 'Dusk';
    return 'Stars Ruling Night';
  }

  update(player, world, network, faunaMgr, explorerMgr, weather, audio, fps) {
    const slots = this.hotbarEl.children;
    for (let i = 0; i < slots.length; i++) {
      slots[i].classList.toggle('active', i === player.selectedSlot);
    }

    this.causalClockEl.textContent = `Causal Time τ: ${world.tau} (${this.getEpochLabel(world.tau)})`;
    if (this.weatherTagEl && weather) {
      const soundLabel = audio?.muted ? 'MUTED [M]' : 'ON [M]';
      this.weatherTagEl.textContent = `Weather: ${weather.currentSpec.label} [V] • Sound: ${soundLabel}`;
    }

    if (this.reactionFade > 0) {
      this.reactionFade--;
      this.reactionFeedEl.textContent = this.reactionMessage;
    } else {
      this.reactionFeedEl.textContent = '';
    }

    if (player.targetBlock) {
      const b = BLOCKS[player.targetBlock.blockId];
      if (b) {
        const traits = [];
        if (b.discovered) traits.push('UNCREATED');
        if (b.luminous) traits.push('Luminous');
        if (b.polarity > 0) traits.push(`PULL +${b.polarity}`);
        if (b.polarity < 0) traits.push(`PUSH ${b.polarity}`);
        if (b.ferrous) traits.push('Ferrous');
        if (b.loose) traits.push('Loose');
        if (b.anchored) traits.push('Anchored');
        const forgeHint = b.workstation
          ? ' • [F] Use workstation'
          : b.key === 'astral_forge'
          ? ' • [F] Open Forge'
          : b.is_polyblock
          ? ' • Chisel to carve/assemble'
          : '';
        this.inspectorEl.textContent = `${b.name} (${b.category}) • Mass ${b.mass}${traits.length ? ' • ' + traits.join(', ') : ''}${forgeHint}`;
        this.inspectorEl.classList.remove('hidden');
      }
    } else {
      this.inspectorEl.classList.add('hidden');
    }

    if (this.debugVisible) {
      const rel = player.relativeCoords;
      const fertility = world.getFertilityAt(player.pos.x, player.pos.z);
      const landType =
        player.inWater || player.pos.y <= world.seaLevel
          ? 'Ocean Basin'
          : fertility > -0.15
          ? 'Fruitful Land'
          : 'Barren Land';
      const discoveredCount = Object.values(BLOCKS).filter((b) => b.discovered).length;

      this.debugEl.innerHTML = `
        <b>Nobdouble dev-20261203c</b> (${fps} FPS)<br>
        Manifold: ${world.sizeX}×${world.sizeY}×${world.sizeZ} • View Range: 7× (384m Horizon)<br>
        Causal Time (τ): ${world.tau} • ${this.getEpochLabel(world.tau)} • Weather: ${weather?.currentSpec.label}<br>
        Observer Î”XYZ: ${rel.dx.toFixed(2)} / ${rel.dy.toFixed(2)} / ${rel.dz.toFixed(2)}<br>
        Biome: ${landType} (Fertility ${fertility.toFixed(2)}) • Metric g=${player.localMetric.toFixed(3)}x<br>
        Chunks: ${world.chunkSlots.size} (${world.canonicalGeos.size} unique) • Active Water: ${world.activeWater.size}<br>
        Fauna: ${faunaMgr.entities.size} • Explorers: ${explorerMgr?.explorers.size ?? 0} • Uncreated Matter: ${discoveredCount}
      `;
    }
  }
}
