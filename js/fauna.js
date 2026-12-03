import * as THREE from 'three';

/**
 * Renders & locally simulates living Alpha-style voxel fauna across fruitful lands & oceans
 * Scaled for 7x view range with articulated limbs and smooth motion interpolation.
 */
export class FaunaManager {
  constructor(scene, world) {
    this.scene = scene;
    this.world = world;
    this.entities = new Map();
    this.animTime = 0;
  }

  seedLocalFauna() {
    this.clear();
    let id = 1;
    const step = 28;
    for (let x = 8; x < this.world.sizeX; x += step) {
      for (let z = 8; z < this.world.sizeZ; z += step) {
        if (id > 96) return;
        let groundY = 1;
        for (let y = this.world.sizeY - 2; y >= 1; y--) {
          if (this.world.isSolid(x, y, z)) {
            groundY = y + 1;
            break;
          }
        }
        const isWater = this.world.isFluid(x, this.world.seaLevel, z);
        if (isWater) {
          this.upsertEntity({
            id: id++,
            species: 'turtle',
            aquatic: true,
            aerial: false,
            x: x + 0.5,
            y: this.world.seaLevel - 0.35,
            z: z + 0.5,
            yaw: (x + z) * 0.5,
          });
        } else if (this.world.getBlock(x, groundY - 1, z) === this.world.idOf('grass')) {
          const pick = (x + z) % 3;
          const species = pick === 0 ? 'sheep' : pick === 1 ? 'boar' : 'heron';
          this.upsertEntity({
            id: id++,
            species,
            aquatic: false,
            aerial: species === 'heron',
            x: x + 0.5,
            y: groundY + (species === 'heron' ? 3 : 0),
            z: z + 0.5,
            yaw: x * 0.7,
          });
        }
      }
    }
  }

  syncFromServer(faunaList) {
    const activeIds = new Set();
    for (const dto of faunaList) {
      activeIds.add(dto.id);
      this.upsertEntity(dto);
    }
    for (const [id, item] of this.entities.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(item.mesh);
        this.entities.delete(id);
      }
    }
  }

  upsertEntity(data) {
    let entry = this.entities.get(data.id);
    if (!entry) {
      const built = this.createSpeciesMesh(data.species);
      this.scene.add(built.group);
      entry = {
        data: { ...data },
        renderPos: { x: data.x, y: data.y, z: data.z, yaw: data.yaw },
        mesh: built.group,
        parts: built.parts,
      };
      this.entities.set(data.id, entry);
    } else {
      Object.assign(entry.data, data);
    }
  }

  stepLocal(tau) {
    for (const entry of this.entities.values()) {
      const f = entry.data;
      const turn = (((tau * 17 + f.id * 31) % 7) - 3) * 0.28;
      const newYaw = f.yaw + turn;
      const speed = f.aerial ? 0.85 : 0.45;
      const nx = (((f.x - Math.sin(newYaw) * speed) % this.world.sizeX) + this.world.sizeX) % this.world.sizeX;
      const nz = (((f.z - Math.cos(newYaw) * speed) % this.world.sizeZ) + this.world.sizeZ) % this.world.sizeZ;

      let groundY = 1;
      for (let y = this.world.sizeY - 2; y >= 1; y--) {
        if (this.world.isSolid(nx, y, nz)) {
          groundY = y + 1;
          break;
        }
      }
      const isWater = this.world.isFluid(nx, this.world.seaLevel, nz);
      if (f.aquatic && isWater) {
        f.x = nx;
        f.z = nz;
        f.y = this.world.seaLevel - 0.35;
        f.yaw = newYaw;
      } else if (f.aerial) {
        f.x = nx;
        f.z = nz;
        f.y = Math.max(groundY, this.world.seaLevel) + 3.2;
        f.yaw = newYaw;
      } else if (!f.aquatic && !isWater && Math.abs(groundY - f.y) <= 1.5) {
        f.x = nx;
        f.z = nz;
        f.y = groundY;
        f.yaw = newYaw;
      } else {
        f.yaw = newYaw + Math.PI * 0.75;
      }
    }
  }

  createSpeciesMesh(species) {
    const group = new THREE.Group();
    const parts = { legs: [], wings: [] };

    if (species === 'sheep') {
      const wool = new THREE.Mesh(
        new THREE.BoxGeometry(0.75, 0.58, 1.02),
        new THREE.MeshLambertMaterial({ color: 0xf2f0eb })
      );
      wool.position.y = 0.68;
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.42, 0.45),
        new THREE.MeshLambertMaterial({ color: 0xd9b398 })
      );
      head.position.set(0, 0.82, -0.62);
      const legGeo = new THREE.BoxGeometry(0.16, 0.42, 0.16);
      const legMat = new THREE.MeshLambertMaterial({ color: 0x6b5344 });
      for (const [lx, lz] of [[-0.22, -0.34], [0.22, -0.34], [-0.22, 0.34], [0.22, 0.34]]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(lx, 0.21, lz);
        group.add(leg);
        parts.legs.push(leg);
      }
      group.add(wool, head);
    } else if (species === 'boar') {
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.7, 0.54, 0.98),
        new THREE.MeshLambertMaterial({ color: 0x8c583a })
      );
      body.position.y = 0.58;
      const snout = new THREE.Mesh(
        new THREE.BoxGeometry(0.42, 0.36, 0.45),
        new THREE.MeshLambertMaterial({ color: 0xb87654 })
      );
      snout.position.set(0, 0.6, -0.6);
      const legGeo = new THREE.BoxGeometry(0.16, 0.36, 0.16);
      const legMat = new THREE.MeshLambertMaterial({ color: 0x4d3020 });
      for (const [lx, lz] of [[-0.22, -0.32], [0.22, -0.32], [-0.22, 0.32], [0.22, 0.32]]) {
        const leg = new THREE.Mesh(legGeo, legMat);
        leg.position.set(lx, 0.18, lz);
        group.add(leg);
        parts.legs.push(leg);
      }
      group.add(body, snout);
    } else if (species === 'turtle') {
      const shell = new THREE.Mesh(
        new THREE.BoxGeometry(0.85, 0.32, 0.95),
        new THREE.MeshLambertMaterial({ color: 0x2e7d46 })
      );
      shell.position.y = 0.25;
      const head = new THREE.Mesh(
        new THREE.BoxGeometry(0.28, 0.24, 0.3),
        new THREE.MeshLambertMaterial({ color: 0x5ca864 })
      );
      head.position.set(0, 0.28, -0.55);
      const finGeo = new THREE.BoxGeometry(0.32, 0.08, 0.22);
      const finMat = new THREE.MeshLambertMaterial({ color: 0x4b9253 });
      for (const [lx, lz] of [[-0.5, -0.22], [0.5, -0.22], [-0.46, 0.3], [0.46, 0.3]]) {
        const fin = new THREE.Mesh(finGeo, finMat);
        fin.position.set(lx, 0.18, lz);
        group.add(fin);
        parts.wings.push(fin);
      }
      group.add(shell, head);
    } else {
      // Sky Heron
      const body = new THREE.Mesh(
        new THREE.BoxGeometry(0.32, 0.28, 0.72),
        new THREE.MeshLambertMaterial({ color: 0xe6eef8 })
      );
      const leftWing = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.07, 0.34),
        new THREE.MeshLambertMaterial({ color: 0xb8cce4 })
      );
      leftWing.position.set(-0.46, 0.04, 0);
      const rightWing = new THREE.Mesh(
        new THREE.BoxGeometry(0.68, 0.07, 0.34),
        new THREE.MeshLambertMaterial({ color: 0xb8cce4 })
      );
      rightWing.position.set(0.46, 0.04, 0);
      parts.wings.push(leftWing, rightWing);
      group.add(body, leftWing, rightWing);
    }
    return { group, parts };
  }

  updateProjection(observerPos, dt = 0.016) {
    this.animTime += dt;
    const viewDist = 364; // 7x original 52-block entity view range
    const lerpAlpha = Math.min(1, dt * 7.0);

    for (const entry of this.entities.values()) {
      const f = entry.data;
      const rp = entry.renderPos;

      const stepDx = this.world.shortestDelta(f.x, rp.x, this.world.sizeX);
      const stepDz = this.world.shortestDelta(f.z, rp.z, this.world.sizeZ);
      rp.x = ((rp.x + stepDx * lerpAlpha) % this.world.sizeX + this.world.sizeX) % this.world.sizeX;
      rp.z = ((rp.z + stepDz * lerpAlpha) % this.world.sizeZ + this.world.sizeZ) % this.world.sizeZ;
      rp.y += (f.y - rp.y) * lerpAlpha;
      rp.yaw += (f.yaw - rp.yaw) * lerpAlpha;

      const relDx = this.world.shortestDelta(rp.x, observerPos.x, this.world.sizeX);
      const relDz = this.world.shortestDelta(rp.z, observerPos.z, this.world.sizeZ);
      if (Math.abs(relDx) > viewDist || Math.abs(relDz) > viewDist) {
        entry.mesh.visible = false;
        continue;
      }
      entry.mesh.visible = true;
      const projX = observerPos.x + relDx;
      const projZ = observerPos.z + relDz;
      const bob = f.aerial
        ? Math.sin(this.animTime * 4.5 + f.id) * 0.18
        : f.aquatic
        ? Math.sin(this.animTime * 2.5 + f.id) * 0.06
        : 0;
      const projY = this.world.applyCurvature(rp.y + bob, relDx, relDz);
      entry.mesh.position.set(projX, projY, projZ);
      entry.mesh.rotation.y = rp.yaw;

      // Animate legs & wings
      const phase = this.animTime * 6 + f.id * 1.3;
      if (entry.parts.legs.length === 4) {
        entry.parts.legs[0].rotation.x = Math.sin(phase) * 0.35;
        entry.parts.legs[1].rotation.x = -Math.sin(phase) * 0.35;
        entry.parts.legs[2].rotation.x = -Math.sin(phase) * 0.35;
        entry.parts.legs[3].rotation.x = Math.sin(phase) * 0.35;
      }
      if (entry.parts.wings.length === 2) {
        const flap = Math.sin(this.animTime * 9.5 + f.id) * 0.42;
        entry.parts.wings[0].rotation.z = flap;
        entry.parts.wings[1].rotation.z = -flap;
      }
    }
  }

  clear() {
    for (const entry of this.entities.values()) {
      this.scene.remove(entry.mesh);
    }
    this.entities.clear();
  }
}
