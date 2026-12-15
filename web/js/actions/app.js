import { $, toast } from '../core/api.js';
import { logout } from '../core/auth.js';
import { state } from '../core/state.js';
import { updateAutoPollUi } from '../core/status.js';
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
    state.autoPollOn = !state.autoPollOn;
    updateAutoPollUi();
    toast(state.autoPollOn ? 'Muat ulang otomatis 15 detik aktif' : 'Muat ulang otomatis dijeda');
  },

  'reload-page': async () => {
    await refresh();
  },

  logout: async () => {
    await logout();
    toast('Anda telah keluar');
  },
};
