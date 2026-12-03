const SETTINGS_KEY = 'nobdouble_settings';

const DEFAULTS = {
  fov: 75,
  sensitivity: 1,
  renderScale: 2,
  volume: 0.7,
  autoWeather: true,
  smoothLighting: true,
};

export function loadSettings() {
  try {
    return { ...DEFAULTS, ...(JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}') || {}) };
  } catch {
    return { ...DEFAULTS };
  }
}

export class MenuController {
  constructor(callbacks) {
    this.callbacks = callbacks;
    this.settings = loadSettings();
    this.view = 'title';
    this.pauseMode = false;
    this.inWorld = false;

    this.overlay = document.getElementById('menu-overlay');
    this.titleEl = document.getElementById('menu-title-view');
    this.multiEl = document.getElementById('menu-multi-view');
    this.settingsEl = document.getElementById('menu-settings-view');
    this.pauseEl = document.getElementById('menu-pause-view');
    this.errorEl = document.getElementById('menu-error');
    this.addressEl = document.getElementById('server-address');

    this.bind();
    this.applySettings();
  }

  bind() {
    document.getElementById('btn-singleplayer')?.addEventListener('click', () => {
      this.callbacks.onStartSingleplayer?.();
    });
    document.getElementById('btn-multiplayer')?.addEventListener('click', () => {
      this.showView('multi');
      this.addressEl?.focus();
      this.addressEl?.select();
    });
    document.getElementById('btn-settings')?.addEventListener('click', () => this.showView('settings'));
    document.getElementById('btn-multi-back')?.addEventListener('click', () => this.showView('title'));
    document.getElementById('btn-settings-back')?.addEventListener('click', () => {
      this.persist();
      this.showView(this.pauseMode ? 'pause' : 'title');
    });
    document.getElementById('btn-pause-settings')?.addEventListener('click', () => {
      this.pauseMode = true;
      this.showView('settings');
    });
    document.getElementById('btn-resume')?.addEventListener('click', () => {
      this.callbacks.onResume?.();
    });
    document.getElementById('btn-quit')?.addEventListener('click', () => {
      this.callbacks.onQuitToTitle?.();
    });
    document.getElementById('btn-connect')?.addEventListener('click', () => this.connect());
    this.addressEl?.addEventListener('keydown', (e) => {
      if (e.code === 'Enter') this.connect();
    });

    const bindRange = (id, key, transform = Number) => {
      const el = document.getElementById(id);
      if (!el) return;
      el.value = String(this.settings[key]);
      el.addEventListener('input', () => {
        this.settings[key] = transform(el.value);
        this.applySettings();
        const out = document.getElementById(`${id}-val`);
        if (out) out.textContent = String(this.settings[key]);
      });
    };
    bindRange('set-fov', 'fov');
    bindRange('set-sensitivity', 'sensitivity');
    bindRange('set-render', 'renderScale');
    bindRange('set-volume', 'volume');
    const fovVal = document.getElementById('set-fov-val');
    if (fovVal) fovVal.textContent = String(this.settings.fov);
    const sensVal = document.getElementById('set-sensitivity-val');
    if (sensVal) sensVal.textContent = String(this.settings.sensitivity);
    const renderVal = document.getElementById('set-render-val');
    if (renderVal) renderVal.textContent = String(this.settings.renderScale);
    const volVal = document.getElementById('set-volume-val');
    if (volVal) volVal.textContent = String(this.settings.volume);

    document.getElementById('set-weather')?.addEventListener('change', (e) => {
      this.settings.autoWeather = e.target.checked;
      this.applySettings();
    });
    document.getElementById('set-weather').checked = this.settings.autoWeather;
    document.getElementById('set-smooth')?.addEventListener('change', (e) => {
      this.settings.smoothLighting = e.target.checked;
      this.applySettings();
    });
    document.getElementById('set-smooth').checked = this.settings.smoothLighting;
  }

  connect() {
    const addr = (this.addressEl?.value || '').trim() || 'ws://127.0.0.1:8080';
    this.errorEl.textContent = 'Connecting…';
    this.callbacks.onStartMultiplayer?.(addr, (ok, message) => {
      if (ok) {
        this.errorEl.textContent = '';
        this.callbacks.onEnterWorld?.();
      } else {
        this.errorEl.textContent = message || 'Connection failed. Is the Rust server running?';
      }
    });
  }

  applySettings() {
    this.callbacks.onSettingsChange?.(this.settings);
  }

  persist() {
    try {
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(this.settings));
    } catch {
      /* ignore */
    }
  }

  showView(view) {
    this.view = view;
    this.titleEl?.classList.toggle('hidden', view !== 'title');
    this.multiEl?.classList.toggle('hidden', view !== 'multi');
    this.settingsEl?.classList.toggle('hidden', view !== 'settings');
    this.pauseEl?.classList.toggle('hidden', view !== 'pause');
    this.overlay.classList.remove('hidden');
    document.getElementById('hud')?.classList.add('hidden');
  }

  showPause() {
    this.pauseMode = true;
    this.showView('pause');
  }

  hide() {
    this.inWorld = true;
    this.overlay.classList.add('hidden');
    document.getElementById('hud')?.classList.remove('hidden');
    document.body.requestPointerLock?.();
  }
}
