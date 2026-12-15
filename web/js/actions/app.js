import { $, toast } from '../core/api.js';
import { logout } from '../core/auth.js';
import { state } from '../core/state.js';
import {
  formatPollInterval,
  setAutoPollEnabled,
  setAutoPollInterval,
} from '../core/status.js';
import { refresh } from '../core/actions.js';

function setSidebar(open) {
  document.body.classList.toggle('sidebar-open', open);
  const toggle = $('#sidebarToggle');
  if (toggle) toggle.setAttribute('aria-expanded', String(open));
}

export const appActions = {
  go: async (el) => {
    state.page = el.dataset.page || 'dashboard';
    state.deviceId = null;
    setSidebar(false);
    await refresh();
  },

  'toggle-sidebar': () => {
    setSidebar(!document.body.classList.contains('sidebar-open'));
  },

  'close-sidebar': () => {
    setSidebar(false);
  },

  'toggle-theme': () => {
    const root = document.documentElement;
    const next = root.dataset.theme === 'dark' ? 'light' : 'dark';
    root.dataset.theme = next;
    try {
      localStorage.setItem('rust_acs_theme', next);
    } catch (_) {}
  },

  'toggle-auto-poll': () => {
    const enabled = !state.autoPollOn;
    setAutoPollEnabled(enabled);
    toast(enabled
      ? `Muat ulang otomatis ${formatPollInterval(state.autoPollMs)} aktif`
      : 'Muat ulang otomatis dijeda');
  },

  'set-auto-poll-interval': (el) => {
    const ms = parseInt(el.value, 10);
    if (!Number.isFinite(ms)) return;

    setAutoPollInterval(ms);
    toast(ms === 0
      ? 'Muat ulang otomatis dimatikan (refresh manual)'
      : `Muat ulang otomatis tiap ${formatPollInterval(ms)}`);
  },

  'reload-page': async () => {
    await refresh();
  },

  logout: async () => {
    await logout();
    toast('Anda telah keluar');
  },
};
