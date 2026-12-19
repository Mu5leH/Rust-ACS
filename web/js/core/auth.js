import { $, api, hideLoginOverlay, showLoginOverlay } from './api.js';
import { state } from './state.js';

const ADMIN_ONLY_PAGES = new Set(['settings', 'import', 'profiles']);

export function authRole() {
  return state.auth?.role || 'viewer';
}

export function isAdmin() {
  return authRole() === 'admin';
}

export function isOperator() {
  return authRole() === 'operator';
}

export function isViewer() {
  return authRole() === 'viewer';
}

export function canAccessPage(page) {
  if (isAdmin()) return true;
  return !ADMIN_ONLY_PAGES.has(page);
}

function roleLabel(role) {
  if (role === 'admin') return 'Admin';
  if (role === 'operator') return 'Operator';
  return 'Viewer';
}

function applySessionUi(result) {
  state.auth = {
    authenticated: Boolean(result?.authenticated),
    auth_enabled: Boolean(result?.auth_enabled),
    user: result?.user || '',
    display_name: result?.display_name || result?.user || '',
    role: result?.role || (result?.auth_enabled ? '' : 'admin'),
  };

  document.body.classList.remove('role-admin', 'role-operator', 'role-viewer');
  if (state.auth.authenticated && state.auth.role) {
    document.body.classList.add(`role-${state.auth.role}`);
  }

  const logoutButton = $('#logoutBtn');
  if (logoutButton) {
    logoutButton.hidden = !(state.auth.auth_enabled && state.auth.authenticated);
  }

  const badge = $('#sessionUserBadge');
  if (badge) {
    if (state.auth.authenticated && state.auth.auth_enabled && state.auth.user) {
      const name = state.auth.display_name && state.auth.display_name !== state.auth.user
        ? `${state.auth.display_name} (${state.auth.user})`
        : state.auth.user;
      const text = `${name} · ${roleLabel(state.auth.role)}`;
      badge.textContent = '';
      const label = document.createElement('span');
      label.className = 'pill-label';
      label.textContent = text;
      badge.appendChild(label);
      badge.title = text;
      badge.hidden = false;
    } else {
      badge.textContent = '';
      badge.removeAttribute('title');
      badge.hidden = true;
    }
  }
}

export async function checkAuth() {
  const result = await api('/api/auth/me');
  applySessionUi(result);
  const shouldShowLogin = result.auth_enabled && !result.authenticated;

  if (shouldShowLogin) showLoginOverlay();
  else hideLoginOverlay();

  return result;
}

export async function login(username, password) {
  const result = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ username, password }),
  });

  if (result.ok) {
    hideLoginOverlay();
    await checkAuth();
  }

  return result;
}

export async function logout() {
  await api('/api/auth/logout', { method: 'POST' });
  const view = $('#view');
  if (view) view.innerHTML = '';
  await checkAuth();
}
