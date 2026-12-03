import * as THREE from 'three';

export const ATLAS_COLS = 16;
export const ATLAS_ROWS = 32;
export const TILE_PX = 16;

export const WORLD_SHADER_UNIFORMS = {
  uObserverPos: { value: new THREE.Vector3(48, 12, 48) },
  uCurvature: { value: 0.000105 },
  uTime: { value: 0 },
};

export function applyHorizonCurvatureShader(material, options = {}) {
  const isWater = Boolean(options.isWater);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uObserverPos = WORLD_SHADER_UNIFORMS.uObserverPos;
    shader.uniforms.uCurvature = WORLD_SHADER_UNIFORMS.uCurvature;
    shader.uniforms.uTime = WORLD_SHADER_UNIFORMS.uTime;

    shader.vertexShader =
      `uniform vec3 uObserverPos;\nuniform float uCurvature;\nuniform float uTime;\n` +
      shader.vertexShader;

    const waterSnippet = isWater
      ? `
        float wave = sin(wPos.x * 1.4 + uTime * 2.4) * cos(wPos.z * 1.15 + uTime * 1.8) * 0.032;
        wPos.y += wave;
      `
      : '';

    shader.vertexShader = shader.vertexShader.replace(
      '#include <project_vertex>',
      `
      vec4 wPos = vec4( transformed, 1.0 );
      #ifdef USE_INSTANCING
        wPos = instanceMatrix * wPos;
      #endif
      wPos = modelMatrix * wPos;
      vec2 relXZ = wPos.xz - uObserverPos.xz;
      ${waterSnippet}
      wPos.y -= uCurvature * dot(relXZ, relXZ);
      vec4 mvPosition = viewMatrix * wPos;
      gl_Position = projectionMatrix * mvPosition;
      `
    );
  };
  material.customProgramCacheKey = () => (isWater ? 'nob_curved_water_v1' : 'nob_curved_v1');
  return material;
}

function hash2D(x, y) {
  return (((Math.sin(x * 12.9898 + y * 78.233) * 43758.5453) % 1) + 1) % 1;
}

function rgbStr(rgb, delta = 0, alpha = 1) {
  const r = Math.min(255, Math.max(0, Math.round(rgb[0] + delta)));
  const g = Math.min(255, Math.max(0, Math.round(rgb[1] + delta)));
  const b = Math.min(255, Math.max(0, Math.round(rgb[2] + delta)));
  return alpha < 1 ? `rgba(${r},${g},${b},${alpha})` : `rgb(${r},${g},${b})`;
}

function fillNoise(ctx, baseRgb, variance, startY = 0, height = 16, alpha = 1) {
  for (let y = startY; y < startY + height; y++) {
    for (let x = 0; x < 16; x++) {
      const n = hash2D(x, y) * 2 - 1;
      ctx.fillStyle = rgbStr(baseRgb, Math.round(n * variance), alpha);
      ctx.fillRect(x, y, 1, 1);
    }
  }
}

export function drawPatternOnCtx(ctx, texSpec, transparent = false) {
  ctx.clearRect(0, 0, 16, 16);
  const base = texSpec?.base || [140, 140, 140];
  const accent = texSpec?.accent || [220, 220, 220];
  const variance = texSpec?.variance ?? 16;
  const opacity = transparent ? (texSpec?.opacity ?? 0.65) : 1.0;
  const pattern = texSpec?.pattern || 'noise';

  if (pattern === 'grass_side') {
    fillNoise(ctx, base, variance);
    fillNoise(ctx, accent, variance, 0, 4);
    ctx.fillStyle = rgbStr(accent, 0);
    for (let x = 0; x < 16; x += 2) ctx.fillRect(x, 4, 1, 2);
  } else if (pattern === 'cobble') {
    fillNoise(ctx, base, variance);
    ctx.fillStyle = rgbStr(accent, 0);
    for (let y = 0; y < 16; y += 4) {
      ctx.fillRect(0, y, 16, 1);
      ctx.fillRect((y * 2) % 16, y, 1, 4);
    }
  } else if (pattern === 'bricks') {
    fillNoise(ctx, base, variance);
    ctx.fillStyle = rgbStr(accent, -10);
    for (let y = 0; y < 16; y += 4) {
      ctx.fillRect(0, y, 16, 1);
      const offset = (y / 4) % 2 === 0 ? 0 : 4;
      for (let x = offset; x < 16; x += 8) ctx.fillRect(x, y, 1, 4);
    }
  } else if (pattern === 'planks') {
    fillNoise(ctx, base, variance);
    ctx.fillStyle = rgbStr(accent, 0);
    for (let y = 0; y < 16; y += 4) ctx.fillRect(0, y, 16, 1);
  } else if (pattern === 'log') {
    fillNoise(ctx, base, variance);
    ctx.fillStyle = rgbStr(accent, 0);
    for (let x = 2; x < 16; x += 4) ctx.fillRect(x, 0, 1, 16);
  } else if (pattern === 'leaves') {
    fillNoise(ctx, base, variance);
    ctx.fillStyle = rgbStr(accent, 0);
    for (let i = 0; i < 24; i++) ctx.fillRect((i * 7) % 16, (i * 11) % 16, 2, 2);
  } else if (pattern === 'water') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.fillStyle = rgbStr(accent, 0, Math.min(1, opacity + 0.14));
    for (let y = 2; y < 16; y += 5) ctx.fillRect((y * 3) % 11, y, 5, 1);
  } else if (pattern === 'frame') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.strokeStyle = rgbStr(accent, 0, opacity);
    ctx.strokeRect(2.5, 2.5, 11, 11);
    ctx.fillStyle = rgbStr(accent, 25, opacity);
    ctx.fillRect(6, 6, 4, 4);
  } else if (pattern === 'forge') {
    fillNoise(ctx, base, variance);
    ctx.fillStyle = rgbStr(base, -24);
    ctx.fillRect(0, 0, 16, 3);
    ctx.fillRect(0, 13, 16, 3);
    ctx.strokeStyle = rgbStr(accent, 0);
    ctx.strokeRect(1.5, 3.5, 13, 9);
    ctx.fillStyle = rgbStr(accent, 30);
    ctx.fillRect(4, 6, 8, 4);
    ctx.fillStyle = '#fff3b0';
    ctx.fillRect(6, 7, 4, 2);
  } else if (pattern === 'cross') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.fillStyle = rgbStr(accent, 0, opacity);
    ctx.fillRect(7, 2, 2, 12);
    ctx.fillRect(2, 7, 12, 2);
  } else if (pattern === 'crystal') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.fillStyle = rgbStr(accent, 0, opacity);
    for (let i = 0; i < 6; i++) {
      ctx.fillRect(2 + i, 13 - i * 2, 3, 2);
      ctx.fillRect(11 - i, 2 + i * 2, 3, 2);
    }
    ctx.fillStyle = rgbStr(accent, 45, opacity);
    ctx.fillRect(7, 4, 2, 8);
  } else if (pattern === 'runic') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.strokeStyle = rgbStr(accent, 10, opacity);
    ctx.strokeRect(1.5, 1.5, 13, 13);
    ctx.fillStyle = rgbStr(accent, 25, opacity);
    ctx.fillRect(5, 4, 6, 1);
    ctx.fillRect(5, 11, 6, 1);
    ctx.fillRect(7, 4, 2, 8);
    ctx.fillRect(4, 7, 8, 2);
  } else if (pattern === 'swirl') {
    for (let y = 0; y < 16; y++) {
      for (let x = 0; x < 16; x++) {
        const d = Math.hypot(x - 7.5, y - 7.5);
        const a = Math.atan2(y - 7.5, x - 7.5);
        const s = Math.sin(d * 1.1 + a * 2.0);
        const col = s > 0 ? accent : base;
        ctx.fillStyle = rgbStr(col, Math.round(s * 18), opacity);
        ctx.fillRect(x, y, 1, 1);
      }
    }
  } else if (pattern === 'ore') {
    fillNoise(ctx, base, variance);
    const specks = [
      [3, 3, 2, 2], [9, 2, 3, 2], [5, 7, 2, 3],
      [11, 8, 2, 2], [2, 12, 3, 2], [9, 12, 2, 2],
    ];
    for (const [sx, sy, sw, sh] of specks) {
      ctx.fillStyle = rgbStr(accent, 0);
      ctx.fillRect(sx, sy, sw, sh);
      ctx.fillStyle = rgbStr(accent, 28);
      ctx.fillRect(sx, sy, 1, 1);
    }
  } else if (pattern === 'ingot_block') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.strokeStyle = rgbStr(accent, 0, opacity);
    ctx.strokeRect(1.5, 1.5, 13, 13);
    ctx.fillStyle = rgbStr(base, 24, opacity);
    ctx.fillRect(3, 3, 10, 2);
  } else if (pattern === 'glass') {
    fillNoise(ctx, base, variance, 0, 16, opacity);
    ctx.strokeStyle = rgbStr(accent, 0, Math.min(1, opacity + 0.38));
    ctx.strokeRect(0.5, 0.5, 15, 15);
    ctx.fillStyle = rgbStr(accent, 0, Math.min(1, opacity + 0.25));
    ctx.fillRect(3, 3, 3, 1);
    ctx.fillRect(3, 4, 1, 2);
  } else if (pattern === 'plant_grass') {
    const blades = [2, 5, 7, 10, 13];
    blades.forEach((bx, idx) => {
      const h = 7 + ((idx * 3) % 6);
      ctx.fillStyle = rgbStr(base, (idx % 2) * 14);
      ctx.fillRect(bx, 16 - h, 1, h);
      ctx.fillStyle = rgbStr(accent, 0);
      ctx.fillRect(bx + (idx % 2 === 0 ? 1 : -1), 16 - h, 1, 3);
    });
  } else if (pattern === 'plant_flower') {
    ctx.fillStyle = rgbStr(base, 0);
    ctx.fillRect(7, 7, 2, 9);
    ctx.fillRect(5, 10, 2, 2);
    ctx.fillRect(9, 9, 2, 2);
    ctx.fillStyle = rgbStr(accent, 0);
    ctx.fillRect(5, 3, 6, 4);
    ctx.fillRect(6, 2, 4, 6);
    ctx.fillStyle = rgbStr(accent, 35);
    ctx.fillRect(7, 4, 2, 2);
  } else if (pattern === 'plant_fern') {
    ctx.fillStyle = rgbStr(base, 0);
    ctx.fillRect(7, 4, 2, 12);
    for (let y = 5; y <= 13; y += 3) {
      const span = (y - 3) >> 1;
      ctx.fillStyle = rgbStr(accent, -y);
      ctx.fillRect(7 - span, y, span * 2 + 2, 1);
    }
  } else if (pattern === 'plant_berry') {
    ctx.fillStyle = rgbStr(base, 0);
    ctx.fillRect(3, 5, 10, 11);
    ctx.fillRect(5, 3, 6, 2);
    ctx.fillStyle = rgbStr(accent, 0);
    [[4, 7], [10, 6], [6, 11], [11, 12]].forEach(([bx, by]) => ctx.fillRect(bx, by, 2, 2));
  } else if (pattern === 'plant_shrub') {
    ctx.fillStyle = rgbStr(base, 0);
    ctx.fillRect(7, 9, 2, 7);
    ctx.fillRect(4, 6, 3, 3);
    ctx.fillRect(9, 5, 3, 3);
    ctx.fillStyle = rgbStr(accent, 0);
    ctx.fillRect(3, 4, 2, 2);
    ctx.fillRect(11, 3, 2, 2);
  } else {
    fillNoise(ctx, base, variance, 0, 16, opacity);
  }
}

export function buildTextureFromDescriptor(texSpec, transparent = false) {
  const canvas = document.createElement('canvas');
  canvas.width = TILE_PX;
  canvas.height = TILE_PX;
  const ctx = canvas.getContext('2d');
  drawPatternOnCtx(ctx, texSpec, transparent);
  return { canvas };
}

export function buildPreviewCanvas(texSpec, targetCanvas, transparent = false) {
  targetCanvas.width = TILE_PX;
  targetCanvas.height = TILE_PX;
  const ctx = targetCanvas.getContext('2d');
  drawPatternOnCtx(ctx, texSpec, transparent);
}

// Shared 256x512 Texture Atlas (512 16x16 slots) + 5 Render-Pass Materials
const atlasCanvas = document.createElement('canvas');
atlasCanvas.width = ATLAS_COLS * TILE_PX;
atlasCanvas.height = ATLAS_ROWS * TILE_PX;
const atlasCtx = atlasCanvas.getContext('2d');

export const atlasTexture = new THREE.CanvasTexture(atlasCanvas);
atlasTexture.magFilter = THREE.NearestFilter;
atlasTexture.minFilter = THREE.NearestFilter;
atlasTexture.generateMipmaps = false;
atlasTexture.colorSpace = THREE.SRGBColorSpace;

export const MATERIALS = [
  // 0: Opaque solid terrain & blocks
  applyHorizonCurvatureShader(
    new THREE.MeshLambertMaterial({
      map: atlasTexture,
      vertexColors: true,
      side: THREE.FrontSide,
    })
  ),
  // 1: Alpha-cutout cross flora
  applyHorizonCurvatureShader(
    new THREE.MeshLambertMaterial({
      map: atlasTexture,
      alphaTest: 0.4,
      transparent: false,
      depthWrite: true,
      side: THREE.DoubleSide,
      vertexColors: true,
    })
  ),
  // 2: Flowing Water (animated ripples + DoubleSide for underwater surface view)
  applyHorizonCurvatureShader(
    new THREE.MeshLambertMaterial({
      map: atlasTexture,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      side: THREE.DoubleSide,
      vertexColors: true,
    }),
    { isWater: true }
  ),
  // 3: Translucent glass/crystals
  applyHorizonCurvatureShader(
    new THREE.MeshLambertMaterial({
      map: atlasTexture,
      transparent: true,
      opacity: 1.0,
      depthWrite: false,
      side: THREE.FrontSide,
      vertexColors: true,
    })
  ),
  // 4: Luminous / glowing uncreated matter
  applyHorizonCurvatureShader(
    new THREE.MeshLambertMaterial({
      map: atlasTexture,
      emissive: new THREE.Color(0xffffff),
      emissiveMap: atlasTexture,
      emissiveIntensity: 0.55,
      vertexColors: true,
      side: THREE.FrontSide,
    })
  ),
];

export const BLOCKS = {};
export const BLOCKS_BY_KEY = {};
export const REACTIONS = [];
export let GENERATIVE_CONFIG = { enabled: true, prefixes: {}, suffixes: ['Compound'] };
export const HOTBAR_BLOCKS = [1, 12, 13, 14, 15, 16, 8, 30, 36];

let nextTileIndex = 0;
let grassTopTileIndex = -1;
let dirtTileIndex = -1;
let nextLocalDynamicId = 80;

function writeTileToAtlas(iconCanvas) {
  const tileIdx = nextTileIndex++;
  if (tileIdx >= ATLAS_COLS * ATLAS_ROWS) return 0;
  const col = tileIdx % ATLAS_COLS;
  const row = Math.floor(tileIdx / ATLAS_COLS);
  atlasCtx.clearRect(col * TILE_PX, row * TILE_PX, TILE_PX, TILE_PX);
  atlasCtx.drawImage(iconCanvas, col * TILE_PX, row * TILE_PX);
  atlasTexture.needsUpdate = true;
  return tileIdx;
}

export function getTileUV(tileIndex) {
  const col = tileIndex % ATLAS_COLS;
  const row = Math.floor(tileIndex / ATLAS_COLS);
  const eps = 0.012;
  const u0 = (col + eps) / ATLAS_COLS;
  const u1 = (col + 1 - eps) / ATLAS_COLS;
  const v1 = 1 - (row + eps) / ATLAS_ROWS;
  const v0 = 1 - (row + 1 - eps) / ATLAS_ROWS;
  return [u0, v0, u1, v1];
}

export function getBlockRenderPass(blockId) {
  const b = BLOCKS[blockId];
  if (!b) return 0;
  if (b.cross_plant) return 1;
  if (b.fluid) return 2;
  if (b.transparent) return 3;
  if (b.luminous) return 4;
  return 0;
}

export function getBlockTileIndex(blockId, faceType) {
  const b = BLOCKS[blockId];
  if (!b) return 0;
  if (b.key === 'grass') {
    if (faceType === 'top' && grassTopTileIndex !== -1) return grassTopTileIndex;
    if (faceType === 'bottom' && dirtTileIndex !== -1) return dirtTileIndex;
  }
  return b.tileIndex ?? 0;
}

export function getMaterialIndex(blockId, faceType) {
  return getBlockRenderPass(blockId);
}

export function registerSingleBlock(b) {
  if (BLOCKS[b.id]) return BLOCKS[b.id];
  const isTransparent = Boolean(b.transparent && !b.cross_plant);
  const built = buildTextureFromDescriptor(b.texture, isTransparent);
  const tileIndex = writeTileToAtlas(built.canvas);

  if (b.key === 'dirt') dirtTileIndex = tileIndex;
  if (b.key === 'grass') {
    const topBuilt = buildTextureFromDescriptor(
      { pattern: 'noise', base: b.texture?.accent || [78, 186, 56], variance: 18 },
      false
    );
    grassTopTileIndex = writeTileToAtlas(topBuilt.canvas);
  }

  const entry = {
    ...b,
    tileIndex,
    icon: built.canvas,
  };
  BLOCKS[b.id] = entry;
  BLOCKS_BY_KEY[b.key] = entry;
  if (b.id >= nextLocalDynamicId) {
    nextLocalDynamicId = b.id + 1;
  }
  return entry;
}

export function loadChemistryData(data) {
  for (const key of Object.keys(BLOCKS)) delete BLOCKS[key];
  for (const key of Object.keys(BLOCKS_BY_KEY)) delete BLOCKS_BY_KEY[key];
  REACTIONS.length = 0;
  nextTileIndex = 0;
  grassTopTileIndex = -1;
  dirtTileIndex = -1;
  nextLocalDynamicId = 80;
  atlasCtx.clearRect(0, 0, atlasCanvas.width, atlasCanvas.height);

  if (data.generative_synthesis) {
    GENERATIVE_CONFIG = data.generative_synthesis;
  }

  for (const b of data.blocks) {
    registerSingleBlock(b);
  }

  for (const r of data.reactions || []) {
    REACTIONS.push(r);
  }
}

export function registerDiscoveredMatter(blockDef, reactionDef) {
  const registered = registerSingleBlock({ ...blockDef, discovered: true, category: 'discovered' });
  if (reactionDef && !REACTIONS.some((r) => r.id === reactionDef.id)) {
    REACTIONS.push(reactionDef);
  }
  return registered;
}

/**
 * Local offline generative synthesis mirror when server is offline
 */
export function synthesizeUncreatedLocal(idA, idB) {
  if (!GENERATIVE_CONFIG.enabled || idA === 0 || idB === 0 || idA === idB) return null;
  const defA = BLOCKS[idA];
  const defB = BLOCKS[idB];
  if (!defA || !defB || defA.reactivity === 0 || defB.reactivity === 0 || defA.anchored || defB.anchored) {
    return null;
  }
  if (defA.reactivity < 2 && defB.reactivity < 2) return null;

  const [lo, hi] = defA.key < defB.key ? [defA, defB] : [defB, defA];
  const synthKey = `uncreated_${lo.key}_${hi.key}`;
  if (BLOCKS_BY_KEY[synthKey]) {
    const existing = BLOCKS_BY_KEY[synthKey];
    return {
      name: `${existing.name} Synthesis`,
      productA: existing.id,
      productB: 0,
      created: null,
    };
  }

  if (nextLocalDynamicId >= 250) return null;
  const newId = nextLocalDynamicId++;
  const tagA = lo.synthesis_tag || 'mineral';
  const tagB = hi.synthesis_tag || 'crystal';
  const seed = lo.id * 31 + hi.id * 17;

  const prefs = GENERATIVE_CONFIG.prefixes?.[tagA] || ['Neo'];
  const prefix = prefs[seed % prefs.length];
  const suffs = GENERATIVE_CONFIG.suffixes || ['Compound'];
  const suffix = suffs[Math.floor(seed / 3) % suffs.length];
  const shortB = hi.name.split(' ')[0] || 'Matter';
  const newName = `${prefix}-${shortB} ${suffix}`;

  const c1 = lo.texture?.accent || lo.texture?.base || [140, 140, 140];
  const c2 = hi.texture?.accent || hi.texture?.base || [180, 180, 180];
  const blendedBase = [
    Math.round((c1[0] + c2[0]) / 2),
    Math.round((c1[1] + c2[1]) / 2),
    Math.round((c1[2] + c2[2]) / 2),
  ];
  const blendedAccent = [
    Math.min(255, Math.max(c1[0], c2[0]) + 24),
    Math.min(255, Math.max(c1[1], c2[1]) + 24),
    Math.min(255, Math.max(c1[2], c2[2]) + 24),
  ];
  const patterns = ['frame', 'cross', 'ingot_block', 'ore', 'crystal', 'runic'];

  let polarity = Math.max(-2, Math.min(2, (lo.polarity || 0) + (hi.polarity || 0)));
  if ((tagA === 'metal' && tagB === 'volatile') || (tagB === 'metal' && tagA === 'volatile')) polarity = 1;
  else if ((tagA === 'crystal' && tagB === 'volatile') || (tagB === 'crystal' && tagA === 'volatile')) polarity = -1;

  const newBlockDef = {
    id: newId,
    key: synthKey,
    name: newName,
    category: 'discovered',
    solid: true,
    fluid: false,
    transparent: false,
    cross_plant: false,
    luminous: tagA === 'cosmic' || tagB === 'cosmic',
    mass: Math.max(1, Math.min(6, Math.round(((lo.mass || 1) + (hi.mass || 1)) / 2))),
    polarity,
    ferrous: Boolean(lo.ferrous || hi.ferrous),
    loose: Boolean(lo.loose && hi.loose),
    anchored: false,
    synthesis_tag: 'cosmic',
    reactivity: 1,
    in_creative: true,
    discovered: true,
    texture: {
      pattern: patterns[seed % patterns.length],
      base: blendedBase,
      accent: blendedAccent,
      variance: 18,
    },
  };

  const rxDef = {
    id: `emergent_${synthKey}`,
    name: `Emergent ${newName}`,
    reactant_a: defA.key,
    reactant_b: defB.key,
    catalyst: null,
    product_a: synthKey,
    product_b: 'air',
    formula: `${defA.name} + ${defB.name} -> ${newName} [UNCREATED]`,
    emergent: true,
  };

  const regBlock = registerDiscoveredMatter(newBlockDef, rxDef);
  return {
    name: rxDef.name,
    productA: regBlock.id,
    productB: 0,
    created: { block: regBlock, reaction: rxDef },
  };
}

/**
 * Generates a suggested name & blended descriptor for the Player Forge Workshop
 */
export function suggestForgedSpec(ingredients) {
  const valid = ingredients.filter(Boolean);
  if (valid.length === 0) {
    return {
      name: 'Void Shard',
      base: [120, 140, 210],
      accent: [220, 240, 255],
      pattern: 'crystal',
      mass: 2,
      polarity: 0,
      ferrous: false,
      loose: false,
    };
  }
  const seed = valid.reduce((acc, b, idx) => acc + b.id * (31 + idx * 17), 7);
  const tag = valid[0].synthesis_tag || 'cosmic';
  const prefs = GENERATIVE_CONFIG.prefixes?.[tag] || ['Astral', 'Neo', 'Prismatic'];
  const suffs = GENERATIVE_CONFIG.suffixes || ['Relic', 'Alloy', 'Crystal'];
  const prefix = prefs[seed % prefs.length];
  const mid = (valid[valid.length - 1].name.split(' ')[0] || 'Matter');
  const suffix = suffs[(seed >> 2) % suffs.length];

  let r = 0, g = 0, b = 0;
  let ar = 0, ag = 0, ab = 0;
  let totalMass = 0, pol = 0, ferrous = false;
  for (const item of valid) {
    const c = item.texture?.base || [140, 140, 140];
    const ac = item.texture?.accent || c;
    r += c[0]; g += c[1]; b += c[2];
    ar += ac[0]; ag += ac[1]; ab += ac[2];
    totalMass += item.mass || 1;
    pol += item.polarity || 0;
    if (item.ferrous) ferrous = true;
  }
  const n = valid.length;
  return {
    name: `${prefix}-${mid} ${suffix}`,
    base: [Math.round(r / n), Math.round(g / n), Math.round(b / n)],
    accent: [
      Math.min(255, Math.round(ar / n) + 28),
      Math.min(255, Math.round(ag / n) + 28),
      Math.min(255, Math.round(ab / n) + 28),
    ],
    pattern: ['crystal', 'runic', 'swirl', 'frame', 'ingot_block', 'bricks'][seed % 6],
    mass: Math.max(1, Math.min(8, Math.round(totalMass / n))),
    polarity: Math.max(-2, Math.min(2, pol)),
    ferrous,
    loose: valid.every((v) => v.loose),
  };
}

export function getCropStageBlock(cropKey, stage) {
  return BLOCKS_BY_KEY[`crop_${cropKey}_stage${stage}`] || null;
}

export function allocateNextLocalId() {
  while (BLOCKS[nextLocalDynamicId] && nextLocalDynamicId < 250) {
    nextLocalDynamicId++;
  }
  if (nextLocalDynamicId >= 250) return null;
  return nextLocalDynamicId++;
}
