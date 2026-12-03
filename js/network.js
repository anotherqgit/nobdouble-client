import * as THREE from 'three';

export class NetworkClient {
  constructor(url, world, scene, callbacks) {
    this.url = url;
    this.world = world;
    this.scene = scene;
    this.callbacks = callbacks;
    this.enabled = true;

    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.remotePlayers = new Map();
    this.lastMoveSent = 0;
    this.done = null;
  }

  connect(done = null) {
    this.done = done;
    if (!this.enabled) return;
    try {
      this.ws = new WebSocket(this.url);
    } catch {
      this.callbacks.onStatusChange(false);
      done?.(false, 'Invalid server URL');
      return;
    }

    this.ws.onopen = () => {
      this.connected = true;
      this.callbacks.onStatusChange(true);
      this.done?.(true);
      this.done = null;
    };

    this.ws.onerror = () => {
      this.done?.(false, 'Connection failed');
      this.done = null;
    };

    this.ws.onclose = () => {
      this.connected = false;
      this.callbacks.onStatusChange(false);
      this.done?.(false, 'Connection closed');
      this.done = null;
      for (const mesh of this.remotePlayers.values()) this.scene.remove(mesh);
      this.remotePlayers.clear();
    };

    this.ws.onmessage = (event) => {
      const msg = JSON.parse(event.data);
      this.handlePacket(msg);
    };
  }

  handlePacket(msg) {
    const observerPos = this.callbacks.getObserverPos();
    switch (msg.type) {
      case 'welcome':
        this.playerId = msg.player_id;
        if (msg.chemistry_json && this.callbacks.onChemistrySync) {
          this.callbacks.onChemistrySync(
            JSON.parse(msg.chemistry_json),
            msg.dynamic_blocks || [],
            msg.dynamic_reactions || []
          );
        }
        this.world.loadRleSnapshot(
          msg.size_x,
          msg.size_y,
          msg.size_z,
          msg.sea_level,
          msg.tau,
          msg.rle_blocks,
          observerPos,
          msg.fluid_levels_rle || null
        );
        if (msg.polyblocks && this.callbacks.onPolyblockSync) {
          this.callbacks.onPolyblockSync(msg.polyblocks, true);
        }
        if (msg.weather && this.callbacks.onWeatherSync) {
          this.callbacks.onWeatherSync(msg.weather, true);
        }
        if (msg.fauna && this.callbacks.onFaunaSync) {
          this.callbacks.onFaunaSync(msg.fauna);
        }
        if (msg.explorers && this.callbacks.onExplorersSync) {
          this.callbacks.onExplorersSync(msg.explorers);
        }
        break;

      case 'new_block_created':
        if (this.callbacks.onNewBlockCreated) {
          this.callbacks.onNewBlockCreated(
            msg.block,
            msg.reaction,
            msg.forged_by_player === this.playerId
          );
        }
        break;

      case 'causal_step':
        this.world.tau = msg.tau;
        if (msg.reactions_triggered?.length && this.callbacks.onReactions) {
          this.callbacks.onReactions(msg.reactions_triggered);
        }
        if (msg.deltas && msg.deltas.length > 0) {
          for (const d of msg.deltas) {
            this.world.setBlockRaw(d.x, d.y, d.z, d.block_id, d.fluid_level ?? null);
            this.world.markChunkDirtyAt(d.x, d.z);
          }
          this.world.updateChunksAround(observerPos, false);
        }
        if (msg.fauna && this.callbacks.onFaunaSync) {
          this.callbacks.onFaunaSync(msg.fauna);
        }
        break;

      case 'world_tick':
        if (msg.deltas && msg.deltas.length > 0) {
          for (const d of msg.deltas) {
            this.world.setBlockRaw(d.x, d.y, d.z, d.block_id, d.fluid_level ?? null);
            this.world.markChunkDirtyAt(d.x, d.z);
          }
          this.world.updateChunksAround(observerPos, false);
        }
        if (msg.fauna && this.callbacks.onFaunaSync) {
          this.callbacks.onFaunaSync(msg.fauna);
        }
        if (msg.explorers && this.callbacks.onExplorersSync) {
          this.callbacks.onExplorersSync(msg.explorers);
        }
        if (msg.weather && this.callbacks.onWeatherSync) {
          this.callbacks.onWeatherSync(msg.weather, true);
        }
        break;

      case 'polyblock_edit':
        if (this.callbacks.onPolyblockSync) {
          this.callbacks.onPolyblockSync([[msg.index, msg.lo, msg.hi]], false);
        }
        break;

      case 'weather_changed':
        if (msg.weather && this.callbacks.onWeatherSync) {
          this.callbacks.onWeatherSync(msg.weather, false);
        }
        break;

      case 'explorer_gift':
        if (msg.player_id === this.playerId && this.callbacks.onExplorerGift) {
          this.callbacks.onExplorerGift(msg);
        }
        break;

      case 'player_moved':
        if (msg.player_id === this.playerId) return;
        this.updateRemotePlayer(msg, observerPos);
        break;

      case 'player_left': {
        const mesh = this.remotePlayers.get(msg.player_id);
        if (mesh) {
          this.scene.remove(mesh);
          this.remotePlayers.delete(msg.player_id);
        }
        break;
      }
    }
  }

  updateRemotePlayer({ player_id, x, y, z, yaw }, observerPos) {
    let avatar = this.remotePlayers.get(player_id);
    if (!avatar) {
      avatar = this.createPlayerAvatar();
      this.scene.add(avatar);
      this.remotePlayers.set(player_id, avatar);
    }
    const relDx = this.world.shortestDelta(x, observerPos.x, this.world.sizeX);
    const relDz = this.world.shortestDelta(z, observerPos.z, this.world.sizeZ);
    const projX = observerPos.x + relDx;
    const projZ = observerPos.z + relDz;
    const projY = this.world.applyCurvature(y, relDx, relDz);

    avatar.position.set(projX, projY, projZ);
    avatar.rotation.y = yaw;
  }

  createPlayerAvatar() {
    const group = new THREE.Group();
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(0.6, 1.2, 0.3),
      new THREE.MeshLambertMaterial({ color: 0x00aaaa })
    );
    body.position.y = 0.6;

    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.5, 0.5),
      new THREE.MeshLambertMaterial({ color: 0xd9a077 })
    );
    head.position.y = 1.45;

    group.add(body, head);
    return group;
  }

  sendBlockChange(x, y, z, blockId) {
    if (!this.connected) return;
    this.ws.send(JSON.stringify({ type: 'set_block', x, y, z, block_id: blockId }));
  }

  sendCausalPulse(x, y, z) {
    if (!this.connected) return;
    this.ws.send(JSON.stringify({ type: 'causal_pulse', x, y, z }));
  }

  sendCycleWeather() {
    if (!this.connected) return;
    this.ws.send(JSON.stringify({ type: 'cycle_weather' }));
  }

  sendInteractExplorer(pos) {
    if (!this.connected) return;
    this.ws.send(
      JSON.stringify({
        type: 'interact_explorer',
        x: this.world.wrapX(pos.x),
        y: pos.y,
        z: this.world.wrapZ(pos.z),
      })
    );
  }

  sendSetWeather(weather) {
    if (!this.connected) return;
    this.ws.send(JSON.stringify({ type: 'set_weather', weather }));
  }

  sendPolyblockEdit(x, y, z) {
    if (!this.connected) return;
    const idx = this.world.index(this.world.wrapX(x), y, this.world.wrapZ(z));
    const bits = this.world.polyblocks.get(idx);
    if (!bits) return;
    let lo = 0;
    let hi = 0;
    for (let i = 0; i < 32; i++) if (bits[i]) lo |= 1 << i;
    for (let i = 0; i < 32; i++) if (bits[32 + i]) hi |= 1 << i;
    this.ws.send(JSON.stringify({ type: 'polyblock_edit', x: this.world.wrapX(x), y, z: this.world.wrapZ(z), bits: [lo >>> 0, hi >>> 0] }));
  }

  sendForgeUncreated(payload) {
    if (!this.connected) return;
    this.ws.send(JSON.stringify({ type: 'forge_uncreated', ...payload }));
  }

  sendMove(pos, yaw, pitch, nowMs, steppedVoxel) {
    if (!this.connected || (!steppedVoxel && nowMs - this.lastMoveSent < 50)) return;
    this.lastMoveSent = nowMs;
    this.ws.send(
      JSON.stringify({
        type: 'move',
        x: Number(this.world.wrapX(pos.x).toFixed(3)),
        y: Number(pos.y.toFixed(3)),
        z: Number(this.world.wrapZ(pos.z).toFixed(3)),
        yaw: Number(yaw.toFixed(3)),
        pitch: Number(pitch.toFixed(3)),
        stepped_voxel: steppedVoxel,
      })
    );
  }
}
