import * as THREE from 'three';

/**
 * Celestial Dome (scaled for 7x viewing range):
 * - The Sun rules the day (glowing solar disc + warm halo)
 * - The Stars & Crescent Moon rule the night (multi-magnitude starfield + lunar disc)
 * - Integrates smoothly with atmospheric weather tint & cloud cover
 */
export class CelestialDome {
  constructor(scene) {
    this.group = new THREE.Group();
    scene.add(this.group);

    this.visualTau = 0;

    // 1. Sun Disc & Halo (far beyond 384-block 7x terrain horizon)
    const sunGeo = new THREE.PlaneGeometry(54, 54);
    const sunMat = new THREE.MeshBasicMaterial({
      color: 0xfff5b8,
      side: THREE.DoubleSide,
      fog: false,
      transparent: true,
      opacity: 1.0,
    });
    this.sunMesh = new THREE.Mesh(sunGeo, sunMat);
    this.sunMat = sunMat;

    const haloGeo = new THREE.PlaneGeometry(98, 98);
    const haloMat = new THREE.MeshBasicMaterial({
      color: 0xffd269,
      transparent: true,
      opacity: 0.34,
      side: THREE.DoubleSide,
      fog: false,
      depthWrite: false,
    });
    this.haloMesh = new THREE.Mesh(haloGeo, haloMat);
    this.haloMat = haloMat;
    this.sunMesh.add(this.haloMesh);
    this.group.add(this.sunMesh);

    // 2. Moon Disc (rules the night alongside the stars)
    const moonGeo = new THREE.PlaneGeometry(38, 38);
    const moonMat = new THREE.MeshBasicMaterial({
      color: 0xdbe9ff,
      side: THREE.DoubleSide,
      fog: false,
      transparent: true,
      opacity: 1.0,
    });
    this.moonMesh = new THREE.Mesh(moonGeo, moonMat);
    this.moonMat = moonMat;
    this.group.add(this.moonMesh);

    // 3. Starfield Dome (900 deterministic stars across the expanded celestial sphere)
    const starCount = 900;
    const positions = new Float32Array(starCount * 3);
    const colors = new Float32Array(starCount * 3);

    for (let i = 0; i < starCount; i++) {
      const u = ((Math.sin(i * 12.9898) * 43758.5453) % 1 + 1) % 1;
      const v = ((Math.sin(i * 78.233) * 29413.1234) % 1 + 1) % 1;
      const theta = u * Math.PI * 2;
      const phi = Math.acos(2 * v - 1);
      const radius = 510;

      positions[i * 3] = radius * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = radius * Math.cos(phi);
      positions[i * 3 + 2] = radius * Math.sin(phi) * Math.sin(theta);

      const tint = 0.72 + ((i * 19) % 28) * 0.01;
      colors[i * 3] = tint;
      colors[i * 3 + 1] = tint;
      colors[i * 3 + 2] = Math.min(1.0, tint + 0.16);
    }

    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    this.starMat = new THREE.PointsMaterial({
      size: 1.65,
      sizeAttenuation: false,
      vertexColors: true,
      transparent: true,
      opacity: 0.0,
      fog: false,
      depthWrite: false,
    });

    this.starField = new THREE.Points(starGeo, this.starMat);
    this.group.add(this.starField);
  }

  update(observerPos, tau, sunLight, ambientLight, skyColor, fog, weatherMod = null, dt = 0.016) {
    this.group.position.copy(observerPos);
    if (Math.abs(tau - this.visualTau) > 12) {
      this.visualTau = tau;
    } else {
      this.visualTau += (tau - this.visualTau) * Math.min(1, dt * 8.0);
    }

    const cycleLen = 240;
    const angle = ((this.visualTau % cycleLen) / cycleLen) * Math.PI * 2;
    const sunHeight = Math.sin(angle);
    const orbitRadius = 465;

    // Position Sun (rules the day)
    this.sunMesh.position.set(
      Math.cos(angle) * orbitRadius,
      sunHeight * orbitRadius,
      Math.sin(angle * 0.5) * 95
    );
    this.sunMesh.lookAt(observerPos);

    // Position Moon opposite the Sun
    this.moonMesh.position.set(
      -Math.cos(angle) * orbitRadius,
      -sunHeight * orbitRadius,
      -Math.sin(angle * 0.5) * 95
    );
    this.moonMesh.lookAt(observerPos);

    // Rotate star dome slowly with causal interactions
    this.starField.rotation.y = angle * 0.35;
    this.starField.rotation.z = 0.28;

    const daylight = Math.max(0.12, (sunHeight + 1) * 0.5);
    const lightDirX = sunHeight > -0.1 ? Math.cos(angle) : -Math.cos(angle);
    const lightDirY = Math.max(0.2, Math.abs(sunHeight));
    sunLight.position.set(
      observerPos.x + lightDirX * 80,
      observerPos.y + lightDirY * 80 + 20,
      observerPos.z + 28
    );
    sunLight.target.position.copy(observerPos);

    const lightMult = weatherMod ? weatherMod.lightMult : 1.0;
    sunLight.intensity = (sunHeight > -0.1 ? 0.28 + daylight * 0.85 : 0.16) * lightMult;
    ambientLight.intensity = (0.28 + daylight * 0.56) * (0.6 + 0.4 * lightMult);

    const daySky = new THREE.Color(0x6da4ff);
    const duskSky = new THREE.Color(0xd97a54);
    const nightSky = new THREE.Color(0x060a18);

    let starVisibility = 1.0;
    if (weatherMod && weatherMod.cloudOpacity > 0.4) {
      starVisibility = Math.max(0.08, 1.0 - weatherMod.cloudOpacity * 0.85);
    }

    if (sunHeight > 0.18) {
      skyColor.copy(daySky);
      this.starMat.opacity = 0.0;
    } else if (sunHeight > -0.18) {
      const t = (sunHeight + 0.18) / 0.36;
      skyColor.copy(duskSky).lerp(daySky, t);
      this.starMat.opacity = Math.max(0, (1 - t) * 0.78) * starVisibility;
    } else {
      const t = Math.max(0, (sunHeight + 1) / 0.82);
      skyColor.copy(nightSky).lerp(duskSky, t);
      this.starMat.opacity = (0.78 + (1 - t) * 0.22) * starVisibility;
    }

    // Apply weather sky tint & lightning flash
    if (weatherMod) {
      if (weatherMod.skyBlend > 0 && weatherMod.skyTint) {
        skyColor.lerp(weatherMod.skyTint, weatherMod.skyBlend);
      }
      if (weatherMod.flash > 0) {
        skyColor.lerp(new THREE.Color(0xeef6ff), Math.min(0.85, weatherMod.flash));
        sunLight.intensity += weatherMod.flash * 2.2;
        ambientLight.intensity += weatherMod.flash * 1.4;
      }
      this.sunMat.opacity = Math.max(0.15, 1.0 - weatherMod.cloudOpacity * 0.75);
      this.haloMat.opacity = 0.34 * Math.max(0.1, 1.0 - weatherMod.cloudOpacity * 0.8);
      this.moonMat.opacity = Math.max(0.18, 1.0 - weatherMod.cloudOpacity * 0.7);
    }

    fog.color.copy(skyColor);
    return { sunHeight, daylight };
  }
}
