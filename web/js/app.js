import { $, toast } from './core/api.js';
import { getAction, registerActions, setRenderer } from './core/actions.js';
import { canAccessPage, checkAuth, isViewer, login } from './core/auth.js';
import { applyLogo, syncBranding } from './core/branding.js';
import { applyStateFromLocation, syncUrlFromState } from './core/router.js';
import { pageTitles, state } from './core/state.js';
import { startAutoPoll, updateAutoPollUi } from './core/status.js';
import { esc } from './core/utils.js';
import { formatClock, initI18n, t } from './core/i18n.js';

import { renderDashboard } from './pages/dashboard.js';
import { renderDevices } from './pages/devices.js';
import { renderDeviceDetail } from './pages/device/index.js';
import { renderAcs } from './pages/acs.js';
import { renderFaults } from './pages/faults.js';
import { renderSettings } from './pages/settings/index.js';
import { renderImport } from './pages/import.js';
import { renderProfiles } from './pages/profiles.js';
import { renderResources } from './pages/resources.js';

import { acsActions } from './actions/acs.js';
import { appActions, syncSidebarCollapseUi } from './actions/app.js';
import { deviceActions } from './actions/devices.js';
import { deviceDetailActions } from './actions/device-detail.js';
import { faultsActions, importActions } from './actions/misc.js';
import { settingsActions } from './actions/settings.js';
import { usersActions } from './actions/users.js';

const PAGES = {
  dashboard: renderDashboard,
  devices: renderDevices,
  detail: renderDeviceDetail,
  acs: renderAcs,
  resources: renderResources,
  faults: renderFaults,
  settings: renderSettings,
  import: renderImport,
  profiles: renderProfiles,
};

const VIEWER_ALLOWED_ACTIONS = new Set([
  'go',
  'open-device',
  'open-overview',
  'filter-devices',
  'set-device-view',
  'set-device-page',
  'set-device-limit',
  'set-fault-page',
  'set-fault-limit',
  'set-acs-tab',
  'set-acs-task-page',
  'set-acs-task-limit',
  'set-detail-tab',
  'set-settings-tab',
  'toggle-detail-section',
  'toggle-panel',
  'toggle-sidebar',
  'toggle-sidebar-collapse',
  'close-sidebar',
  'close-tag-dialog',
  'close-vendor-dialog',
  'toggle-theme',
  'toggle-language',
  'toggle-auto-poll',
  'reload-page',
  'logout',
]);

function isActionAllowed(action) {
  if (!isViewer()) return true;
  return VIEWER_ALLOWED_ACTIONS.has(action);
}

function applyRoleUi() {
  document.querySelectorAll('[data-page]').forEach((element) => {
    const allowed = !element.dataset.page || canAccessPage(element.dataset.page);
    element.hidden = !allowed;
    element.style.display = allowed ? '' : 'none';
  });

  const view = $('#view');
  if (!view) return;
  if (isViewer()) {
    view.querySelectorAll('[data-action]').forEach((element) => {
      if (!isActionAllowed(element.dataset.action)) {
        element.style.display = 'none';
      }
    });
  }
}

function captureFocusState() {
  const element = document.activeElement;
  if (!element || !element.id) return null;

  return {
    id: element.id,
    start: typeof element.selectionStart === 'number' ? element.selectionStart : null,
    end: typeof element.selectionEnd === 'number' ? element.selectionEnd : null,
  };
}

function restoreFocusState(focusSnapshot) {
  if (!focusSnapshot) return;

  const element = document.getElementById(focusSnapshot.id);
  if (!element) return;

  element.focus({ preventScroll: true });
  if (
    focusSnapshot.start !== null
    && typeof element.setSelectionRange === 'function'
    && (element.tagName === 'INPUT' || element.tagName === 'TEXTAREA')
  ) {
    try {
      element.setSelectionRange(focusSnapshot.start, focusSnapshot.end);
    } catch (_) {}
  }
}

function updateChrome() {
  const activePage = state.page === 'detail' ? 'devices' : state.page;
  document.querySelectorAll('#nav button[data-page]').forEach((button) => {
    const active = button.dataset.page === activePage;
    button.classList.toggle('active', active);
    if (active) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  });

  const title = $('#pageTitle');
  if (title) title.textContent = pageTitles[state.page] || 'Rust-ACS';

  document.body.classList.remove('sidebar-open');
  const sidebarToggle = $('#sidebarToggle');
  if (sidebarToggle) sidebarToggle.setAttribute('aria-expanded', 'false');
}

let renderGeneration = 0;

async function renderPage() {
  if (!canAccessPage(state.page)) {
    state.page = 'dashboard';
    state.deviceId = null;
  }
  const generation = ++renderGeneration;
  const context = { isCurrent: () => generation === renderGeneration };

  syncUrlFromState();
  const focusSnapshot = captureFocusState();
  updateChrome();
  applyRoleUi();

  const view = $('#view');
  const renderer = PAGES[state.page] || renderDashboard;

  try {
    if (await renderer(view, context) === false) return;
  } catch (error) {
    if (!context.isCurrent()) return;
    console.error(error);
    view.innerHTML = `
      <section class="card">
        <p class="empty-state">${t('Gagal memuat halaman: {error}', { error: esc(error?.message || t('kesalahan tidak diketahui')) })}</p>
      </section>`;
    toast(t('Gagal memuat halaman'), 'error');
  }

  if (!context.isCurrent()) return;
  syncUrlFromState();
  applyRoleUi();
  restoreFocusState(focusSnapshot);
  updateAutoPollUi();
}

function reportError(error) {
  console.error(error);
  toast(error?.message || t('Terjadi kesalahan'), 'error');
}

function bindEvents() {
  window.addEventListener('popstate', async () => {
    if (document.body.classList.contains('auth-locked')) return;
    applyStateFromLocation();
    await renderPage();
  });

  document.addEventListener('click', async (event) => {
    const element = event.target.closest('[data-action]');
    if (!element || element.disabled) return;

    if (!isActionAllowed(element.dataset.action)) {
      toast(t('Akses ditolak — role viewer hanya dapat melihat data'), 'error');
      return;
    }

    const handler = getAction(element.dataset.action);
    if (!handler) return;

    if (element.tagName === 'A') event.preventDefault();

    try {
      await handler(element, event);
    } catch (error) {
      reportError(error);
    }
  });

  document.addEventListener('change', async (event) => {
    const element = event.target.closest('[data-change]');
    if (!element) return;

    const handler = getAction(element.dataset.change);
    if (!handler) return;

    try {
      await handler(element, event);
    } catch (error) {
      reportError(error);
    }
  });

  document.addEventListener('input', async (event) => {
    const element = event.target.closest('[data-input]');
    if (!element) return;

    const handler = getAction(element.dataset.input);
    if (!handler) return;

    try {
      await handler(element, event);
    } catch (error) {
      reportError(error);
    }
  });

  document.addEventListener('keydown', async (event) => {
    if (event.key === 'Escape' && document.body.classList.contains('sidebar-open')) {
      document.body.classList.remove('sidebar-open');
      const toggle = $('#sidebarToggle');
      if (toggle) toggle.setAttribute('aria-expanded', 'false');
      return;
    }

    if (event.key !== 'Enter') return;

    const element = event.target.closest('[data-keydown]');
    if (!element) return;

    if (!isActionAllowed(element.dataset.keydown)) {
      toast(t('Akses ditolak — role viewer hanya dapat melihat data'), 'error');
      return;
    }

    const handler = getAction(element.dataset.keydown);
    if (!handler) return;

    event.preventDefault();
    try {
      await handler(element, event);
    } catch (error) {
      reportError(error);
    }
  });

  const loginForm = $('#loginForm');
  if (loginForm) {
    loginForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const errorEl = $('#lg_err');
      if (errorEl) errorEl.textContent = '';

      try {
        const result = await login($('#lg_user').value, $('#lg_pass').value);
        if (result.ok) {
          syncUrlFromState({ replace: true });
          await syncBranding();
          await renderPage();
        } else if (errorEl) {
          errorEl.textContent = result.error || t('Login gagal');
        }
      } catch (error) {
        reportError(error);
      }
    });
  }
}

function startClock() {
  const update = () => {
    const clock = $('#clock');
    if (clock) clock.textContent = formatClock(new Date());
  };
  update();
  setInterval(update, 1000);
}

async function initApp() {
  initI18n();
  syncSidebarCollapseUi();
  applyStateFromLocation();
  setRenderer(renderPage);
  registerActions({
    ...appActions,
    ...deviceActions,
    ...deviceDetailActions,
    ...acsActions,
    ...settingsActions,
    ...usersActions,
    ...faultsActions,
    ...importActions,
  });

  bindEvents();
  startClock();
  startAutoPoll();
  applyLogo();

  let auth;
  try {
    auth = await checkAuth();
  } finally {
    document.body.classList.remove('auth-pending');
  }

  if (auth?.auth_enabled && !auth.authenticated) {
    updateAutoPollUi();
    return;
  }

  if ((window.location.pathname.replace(/\/+$/, '') || '/') === '/login') {
    state.page = 'dashboard';
    state.deviceId = null;
  }
  syncUrlFromState({ replace: true });

  await syncBranding();
  await renderPage();
}

initApp().catch(reportError);
