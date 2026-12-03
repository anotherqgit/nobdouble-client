import * as THREE from 'three';

export const WEATHER_TYPES = [
  { key: 'clear', label: 'Clear Breeze', skyTint: 0x6da4ff, skyBlend: 0.0, fogNear: 165, fogFar: 380, lightMult: 1.0, cloudOpacity: 0.25, cloudColor: 0xffffff, wind: 1.2 },
  { key: 'overcast', label: 'Overcast Mist', skyTint: 0x8b9bb0, skyBlend: 0.55, fogNear: 95, fogFar: 270, lightMult: 0.72, cloudOpacity: 0.65, cloudColor: 0xc8d0da, wind: 2.2 },
  { key: 'rain', label: 'Steady Rain', skyTint: 0x4c688a, skyBlend: 0.68, fogNear: 85, fogFar: 255, lightMult: 0.62, cloudOpacity: 0.78, cloudColor: 0x7b8ea3, wind: 4.0 },
  { key: 'storm', label: 'Thunderstorm', skyTint: 0x263245, skyBlend: 0.82, fogNear: 65, fogFar: 215, lightMult: 0.45, cloudOpacity: 0.92, cloudColor: 0x434d5e, wind: 8.5 },
  { key: 'snow', label: 'Gentle Snowfall', skyTint: 0xbdd0e6, skyBlend: 0.64, fogNear: 75, fogFar: 245, lightMult: 0.84, cloudOpacity: 0.72, cloudColor: 0xeaf2fa, wind: 2.4 },
  { key: 'blizzard', label: 'Frost Blizzard', skyTint: 0xd4e2f0, skyBlend: 0.85, fogNear: 38, fogFar: 175, lightMult: 0.76, cloudOpacity: 0.9, cloudColor: 0xf4f8fc, wind: 10.0 },
  { key: 'sandstorm', label: 'Barren Sandstorm', skyTint: 0xc99352, skyBlend: 0.84, fogNear: 36, fogFar: 170, lightMult: 0.74, cloudOpacity: 0.6, cloudColor: 0xd9a86c, wind: 11.5 },
  { key: 'aurora', label: 'Aurora & Starfall', skyTint: 0x102838, skyBlend: 0.45, fogNear: 155, fogFar: 370, lightMult: 0.95, cloudOpacity: 0.16, cloudColor: 0x9cf7dc, wind: 1.5 },
  { key: 'ember_ash', label: 'Pyritic Ember Ash', skyTint: 0x5c362c, skyBlend: 0.65, fogNear: 75, fogFar: 240, lightMult: 0.78, cloudOpacity: 0.68, cloudColor: 0x6b4b44, wind: 3.6 },
];

const WEATHER_MAP = Object.fromEntries(WEATHER_TYPES.map((w) => [w.key, w]));

export class WeatherSystem {
  constructor(scene, world, callbacks = {}) {
    this.scene = scene;
    this.world = world;
    this.callbacks = callbacks;

    this.currentKey = 'clear';
    this.weatherTimer = 55;
    this.time = 0;
    this.lightningTimer = 4.0;
    this.flashIntensity = 0;
    this.lightningGroup = new THREE.Group();
    scene.add(this.lightningGroup);
    this.lightningBolt = null;
    this.boltLife = 0;

    // 1. Voxel Cloud Deck (high altitude across 7x viewing range)
    this.cloudCount = 46;
    const cloudGeo = new THREE.BoxGeometry(18, 3.2, 12);
    this.cloudMat = new THREE.MeshLambertMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.55,
      depthWrite: false,
    });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, this.cloudMat, this.cloudCount);
    this.cloudMesh.frustumCulled = false;
    this.clouds = [];
    for (let i = 0; i < this.cloudCount; i++) {
      const a = (i / this.cloudCount) * Math.PI * 2 + (i % 5) * 0.3;
      const dist = 35 + ((i * 53) % 280);
      this.clouds.push({
        ox: Math.cos(a) * dist,
        oz: Math.sin(a) * dist,
        y: 52 + (i % 4) * 4,
        sx: 0.8 + (i % 3) * 0.55,
        sz: 0.8 + ((i + 1) % 3) * 0.5,
      });
    }
    scene.add(this.cloudMesh);

    // 2. Precipitation / Particle System (Rain / Snow / Sand / Pollen / Embers)
    this.particleCount = 1800;
    this.pOffsets = new Float32Array(this.particleCount * 3);
    this.pSeeds = new Float32Array(this.particleCount);
    const pPos = new Float32Array(this.particleCount * 3);
    const pCol = new Float32Array(this.particleCount * 3);

    for (let i = 0; i < this.particleCount; i++) {
      this.pOffsets[i * 3] = (Math.random() - 0.5) * 76;
      this.pOffsets[i * 3 + 1] = Math.random() * 38;
      this.pOffsets[i * 3 + 2] = (Math.random() - 0.5) * 76;
      this.pSeeds[i] = Math.random() * 100;
    }

    this.particleGeo = new THREE.BufferGeometry();
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    this.particleGeo.setAttribute('color', new THREE.BufferAttribute(pCol, 3));

    this.particleMat = new THREE.PointsMaterial({
      size: 0.24,
      vertexColors: true,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
    });
    this.particles = new THREE.Points(this.particleGeo, this.particleMat);
    this.particles.frustumCulled = false;
    scene.add(this.particles);

    // 3. Aurora Borealis Ribbon Mesh (visible during aurora weather)
    const aurGeo = new THREE.PlaneGeometry(520, 95, 32, 4);
    this.aurBasePos = aurGeo.attributes.position.array.slice();
    const aurColors = new Float32Array(aurGeo.attributes.position.count * 3);
    for (let i = 0; i < aurGeo.attributes.position.count; i++) {
      const t = (i % 33) / 32;
      aurColors[i * 3] = 0.15 + 0.4 * Math.sin(t * Math.PI * 2);
      aurColors[i * 3 + 1] = 0.92;
      aurColors[i * 3 + 2] = 0.55 + 0.4 * Math.cos(t * Math.PI * 3);
    }
    aurGeo.setAttribute('color', new THREE.BufferAttribute(aurColors, 3));
    this.auroraMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    this.auroraMesh = new THREE.Mesh(aurGeo, this.auroraMat);
    this.auroraMesh.position.set(0, 140, -180);
    this.auroraMesh.rotation.x = 0.35;
    this.auroraMesh.frustumCulled = false;
    scene.add(this.auroraMesh);

    // 4. Shooting Stars for Aurora / Clear Night
    this.meteorTimer = 3.0;
    const mGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(-18, 9, -6),
    ]);
    this.meteorMat = new THREE.LineBasicMaterial({
      color: 0xdff8ff,
      transparent: true,
      opacity: 0,
      fog: false,
    });
    this.meteorLine = new THREE.Line(mGeo, this.meteorMat);
    this.meteorActive = 0;
    scene.add(this.meteorLine);

    this.smoothedFogNear = 165;
    this.smoothedFogFar = 380;
    this.smoothedSkyBlend = 0;
    this.smoothedSkyTint = new THREE.Color(0x6da4ff);
    this.smoothedLightMult = 1.0;
    this.smoothedCloudOpacity = 0.25;
  }

  get currentSpec() {
    return WEATHER_MAP[this.currentKey] || WEATHER_TYPES[0];
  }

  setWeather(key, silent = false) {
    if (!WEATHER_MAP[key] || key === this.currentKey) return;
    this.currentKey = key;
    this.weatherTimer = 45 + Math.random() * 45;
    if (!silent && this.callbacks.onWeatherChange) {
      this.callbacks.onWeatherChange(this.currentSpec);
    }
  }

  cycleWeather() {
    const idx = WEATHER_TYPES.findIndex((w) => w.key === this.currentKey);
    const next = WEATHER_TYPES[(idx + 1) % WEATHER_TYPES.length];
    this.setWeather(next.key, false);
    return next;
  }

  pickNextNaturalWeather(fertility, sunHeight) {
    const isNight = sunHeight < -0.12;
    const isBarren = fertility <= -0.15;
    let pool;
    if (isBarren) {
      pool = isNight
        ? ['clear', 'sandstorm', 'aurora', 'ember_ash', 'overcast']
        : ['clear', 'sandstorm', 'overcast', 'ember_ash', 'storm'];
    } else {
      pool = isNight
        ? ['clear', 'aurora', 'rain', 'overcast', 'snow', 'storm']
        : ['clear', 'overcast', 'rain', 'storm', 'snow', 'blizzard'];
    }
    const choices = pool.filter((k) => k !== this.currentKey);
    return choices[Math.floor(Math.random() * choices.length)] || 'clear';
  }

  spawnLightning(observerPos) {
    if (this.lightningBolt) {
      this.lightningGroup.remove(this.lightningBolt);
      this.lightningBolt.geometry.dispose();
      this.lightningBolt = null;
    }

    const angle = Math.random() * Math.PI * 2;
    const dist = 28 + Math.random() * 140;
    const bx = observerPos.x + Math.cos(angle) * dist;
    const bz = observerPos.z + Math.sin(angle) * dist;
    const points = [];
    let cx = bx;
    let cz = bz;
    for (let y = 78; y >= 8; y -= 6) {
      points.push(new THREE.Vector3(cx, y, cz));
      cx += (Math.random() - 0.5) * 6;
      cz += (Math.random() - 0.5) * 6;
    }
    const geo = new THREE.BufferGeometry().setFromPoints(points);
    const mat = new THREE.LineBasicMaterial({
      color: 0xe6f4ff,
      transparent: true,
      opacity: 1.0,
      fog: false,
    });
    this.lightningBolt = new THREE.Line(geo, mat);
    this.lightningGroup.add(this.lightningBolt);
    this.boltLife = 0.24;
    this.flashIntensity = 0.95;

    if (this.callbacks.onThunder) {
      this.callbacks.onThunder(dist);
    }
  }

  update(dt, observerPos, fog, headInWater, autoCycle = true, sunHeight = 0.5) {
    const clampedDt = Math.min(dt, 0.05);
    this.time += clampedDt;

    if (autoCycle) {
      this.weatherTimer -= clampedDt;
      if (this.weatherTimer <= 0) {
        const fertility = this.world.getFertilityAt(observerPos.x, observerPos.z);
        const nextKey = this.pickNextNaturalWeather(fertility, sunHeight);
        this.setWeather(nextKey, false);
      }
    }

    const spec = this.currentSpec;
    const lerpT = Math.min(1, clampedDt * 0.9);
    this.smoothedFogNear += (spec.fogNear - this.smoothedFogNear) * lerpT;
    this.smoothedFogFar += (spec.fogFar - this.smoothedFogFar) * lerpT;
    this.smoothedSkyBlend += (spec.skyBlend - this.smoothedSkyBlend) * lerpT;
    this.smoothedSkyTint.lerp(new THREE.Color(spec.skyTint), lerpT);
    this.smoothedLightMult += (spec.lightMult - this.smoothedLightMult) * lerpT;
    this.smoothedCloudOpacity += (spec.cloudOpacity - this.smoothedCloudOpacity) * lerpT;

    if (headInWater) {
      fog.near = 2;
      fog.far = 30;
    } else {
      fog.near = this.smoothedFogNear;
      fog.far = this.smoothedFogFar;
    }

    // Update voxel clouds
    const dummy = new THREE.Object3D();
    this.cloudMat.opacity = Math.min(0.88, this.smoothedCloudOpacity);
    this.cloudMat.color.lerp(new THREE.Color(spec.cloudColor), lerpT);
    for (let i = 0; i < this.cloudCount; i++) {
      const c = this.clouds[i];
      c.ox += spec.wind * clampedDt * 1.4;
      if (c.ox > 340) c.ox -= 680;
      const wx = observerPos.x + c.ox;
      const wz = observerPos.z + c.oz;
      const wy = this.world.applyCurvature(c.y, c.ox, c.oz);
      dummy.position.set(wx, wy, wz);
      dummy.scale.set(c.sx, 1, c.sz);
      dummy.updateMatrix();
      this.cloudMesh.setMatrixAt(i, dummy.matrix);
    }
    this.cloudMesh.instanceMatrix.needsUpdate = true;

    // Lightning in storm
    if (this.flashIntensity > 0) {
      this.flashIntensity = Math.max(0, this.flashIntensity - clampedDt * 3.8);
    }
    if (this.boltLife > 0) {
      this.boltLife -= clampedDt;
      if (this.lightningBolt) {
        this.lightningBolt.material.opacity = Math.max(0, this.boltLife / 0.24);
      }
      if (this.boltLife <= 0 && this.lightningBolt) {
        this.lightningGroup.remove(this.lightningBolt);
        this.lightningBolt.geometry.dispose();
        this.lightningBolt = null;
      }
    }
    if (this.currentKey === 'storm') {
      this.lightningTimer -= clampedDt;
      if (this.lightningTimer <= 0) {
        this.lightningTimer = 2.8 + Math.random() * 6.5;
        this.spawnLightning(observerPos);
      }
    }

    // Aurora & Shooting Stars
    const targetAurOpacity = this.currentKey === 'aurora' ? 0.55 : 0.0;
    this.auroraMat.opacity += (targetAurOpacity - this.auroraMat.opacity) * Math.min(1, clampedDt * 1.2);
    if (this.auroraMat.opacity > 0.01) {
      this.auroraMesh.position.set(observerPos.x, observerPos.y + 135, observerPos.z - 220);
      const posAttr = this.auroraMesh.geometry.attributes.position;
      for (let i = 0; i < posAttr.count; i++) {
        const bx = this.aurBasePos[i * 3];
        const by = this.aurBasePos[i * 3 + 1];
        const bz = this.aurBasePos[i * 3 + 2];
        const wave = Math.sin(bx * 0.03 + this.time * 1.1) * 18 + Math.cos(bx * 0.07 - this.time * 0.7) * 9;
        posAttr.setXYZ(i, bx, by + wave * 0.4, bz + wave);
      }
      posAttr.needsUpdate = true;
    }

    if (this.currentKey === 'aurora' || (this.currentKey === 'clear' && sunHeight < -0.25)) {
      this.meteorTimer -= clampedDt;
      if (this.meteorTimer <= 0) {
        this.meteorTimer = this.currentKey === 'aurora' ? 1.5 + Math.random() * 2.5 : 7 + Math.random() * 10;
        this.meteorActive = 0.7;
        const angle = Math.random() * Math.PI * 2;
        this.meteorLine.position.set(
          observerPos.x + Math.cos(angle) * 260,
          observerPos.y + 130 + Math.random() * 70,
          observerPos.z + Math.sin(angle) * 260
        );
      }
    }
    if (this.meteorActive > 0) {
      this.meteorActive -= clampedDt;
      this.meteorLine.position.x -= clampedDt * 120;
      this.meteorLine.position.y -= clampedDt * 55;
      this.meteorMat.opacity = Math.max(0, this.meteorActive / 0.7);
    } else {
      this.meteorMat.opacity = 0;
    }

    // Update Precipitation / Atmospheric Particles
    const pAttr = this.particleGeo.attributes.position;
    const cAttr = this.particleGeo.attributes.color;
    const key = this.currentKey;
    const activeCount =
      key === 'clear' ? 280 :
      key === 'overcast' ? 420 :
      key === 'aurora' ? 450 :
      key === 'rain' ? 1350 :
      key === 'storm' ? 1800 :
      key === 'snow' ? 1100 :
      key === 'blizzard' ? 1750 :
      key === 'sandstorm' ? 1650 : 950;

    if (key === 'rain' || key === 'storm') {
      this.particleMat.size = 0.22;
      this.particleMat.opacity = key === 'storm' ? 0.85 : 0.7;
    } else if (key === 'snow' || key === 'blizzard') {
      this.particleMat.size = 0.34;
      this.particleMat.opacity = 0.9;
    } else if (key === 'sandstorm') {
      this.particleMat.size = 0.28;
      this.particleMat.opacity = 0.78;
    } else if (key === 'ember_ash') {
      this.particleMat.size = 0.28;
      this.particleMat.opacity = 0.88;
    } else {
      this.particleMat.size = 0.22;
      this.particleMat.opacity = 0.55;
    }

    for (let i = 0; i < this.particleCount; i++) {
      if (i >= activeCount || headInWater) {
        pAttr.setXYZ(i, observerPos.x, observerPos.y - 200, observerPos.z);
        continue;
      }
      const ix = i * 3;
      const seed = this.pSeeds[i];
      let ox = this.pOffsets[ix];
      let oy = this.pOffsets[ix + 1];
      let oz = this.pOffsets[ix + 2];

      let vx = 0, vy = -1, vz = 0;
      let r = 1, g = 1, b = 1;

      if (key === 'rain' || key === 'storm') {
        vx = key === 'storm' ? 7.5 : 2.5;
        vy = key === 'storm' ? -30 : -22;
        vz = key === 'storm' ? 3.2 : 1.0;
        r = 0.62; g = 0.78; b = 0.98;
      } else if (key === 'snow' || key === 'blizzard') {
        const gust = key === 'blizzard' ? 11.0 : 1.8;
        vx = gust + Math.sin(this.time * 1.8 + seed) * 1.4;
        vy = key === 'blizzard' ? -5.5 : -2.6;
        vz = Math.cos(this.time * 1.5 + seed) * 1.4;
        r = 0.95; g = 0.98; b = 1.0;
      } else if (key === 'sandstorm') {
        vx = 18.0 + Math.sin(seed) * 3.0;
        vy = -1.2 + Math.sin(this.time * 3 + seed) * 1.0;
        vz = 4.5 + Math.cos(seed) * 2.5;
        r = 0.88; g = 0.72; b = 0.42;
      } else if (key === 'ember_ash') {
        const isEmber = i % 3 === 0;
        vx = 2.5 + Math.sin(this.time * 2.1 + seed) * 1.2;
        vy = isEmber ? 2.4 : -2.2;
        vz = Math.cos(this.time * 1.7 + seed) * 1.2;
        if (isEmber) { r = 1.0; g = 0.45; b = 0.12; }
        else { r = 0.45; g = 0.42; b = 0.4; }
      } else if (key === 'aurora') {
        vx = Math.sin(this.time + seed) * 0.8;
        vy = 0.6;
        vz = Math.cos(this.time + seed) * 0.8;
        r = 0.4; g = 0.98; b = 0.75;
      } else {
        // clear / overcast gentle pollen/mist motes
        vx = 1.1 + Math.sin(this.time * 0.9 + seed) * 0.5;
        vy = -0.35;
        vz = Math.cos(this.time * 0.8 + seed) * 0.5;
        r = 0.98; g = 0.95; b = 0.72;
      }

      ox += vx * clampedDt;
      oy += vy * clampedDt;
      oz += vz * clampedDt;

      if (ox > 38) ox -= 76;
      if (ox < -38) ox += 76;
      if (oz > 38) oz -= 76;
      if (oz < -38) oz += 76;
      if (oy < -4) oy += 38;
      if (oy > 34) oy -= 38;

      this.pOffsets[ix] = ox;
      this.pOffsets[ix + 1] = oy;
      this.pOffsets[ix + 2] = oz;

      pAttr.setXYZ(i, observerPos.x + ox, observerPos.y + oy, observerPos.z + oz);
      cAttr.setXYZ(i, r, g, b);
    }
    pAttr.needsUpdate = true;
    cAttr.needsUpdate = true;

    return {
      skyTint: this.smoothedSkyTint,
      skyBlend: this.smoothedSkyBlend,
      lightMult: this.smoothedLightMult,
      cloudOpacity: this.smoothedCloudOpacity,
      flash: this.flashIntensity,
    };
  }
}
