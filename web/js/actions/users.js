import { $, api, toast } from '../core/api.js';
import { checkAuth } from '../core/auth.js';
import { refresh } from '../core/actions.js';
import { t } from '../core/i18n.js';
import { state } from '../core/state.js';

function setField(selector, value) {
  const el = $(selector);
  if (el) el.value = value;
}

function setText(selector, value) {
  const el = $(selector);
  if (el) el.textContent = value;
}

function resetUserForm() {
  setField('#user_form_mode', 'create');
  setField('#user_username', '');
  setField('#user_display', '');
  setField('#user_password', '');
  setField('#user_role', 'viewer');
  setField('#user_enabled', 'true');
  const usernameInput = $('#user_username');
  if (usernameInput) {
    usernameInput.disabled = false;
    usernameInput.placeholder = 'contoh: operator1';
  }
  setText('#userFormTitle', t('Tambah akun'));
  setText('#user_password_hint', t('Wajib untuk akun baru. Kosongkan saat edit jika tidak ingin mengubah password.'));
}

export const usersActions = {
  'edit-user': (el) => {
    const username = el.dataset.username || '';
    const user = (state.settingsUsers || []).find((entry) => entry.username === username);
    if (!user) {
      toast(t('Akun tidak ditemukan'), 'error');
      return;
    }
    setField('#user_form_mode', 'edit');
    setField('#user_username', user.username);
    setField('#user_display', user.display_name || '');
    setField('#user_password', '');
    setField('#user_role', user.role || 'viewer');
    setField('#user_enabled', user.enabled ? 'true' : 'false');
    const usernameInput = $('#user_username');
    if (usernameInput) usernameInput.disabled = true;
    setText('#userFormTitle', t('Edit akun: {username}', { username: user.username }));
    setText('#user_password_hint', t('Kosongkan password jika tidak ingin mengubahnya.'));
    const passwordInput = $('#user_password');
    if (passwordInput) passwordInput.focus();
  },

  'reset-user-form': () => {
    resetUserForm();
  },

  'save-user': async () => {
    const mode = $('#user_form_mode')?.value || 'create';
    const username = ($('#user_username')?.value || '').trim();
    const displayName = ($('#user_display')?.value || '').trim();
    const password = ($('#user_password')?.value || '').trim();
    const role = $('#user_role')?.value || 'viewer';
    const enabled = ($('#user_enabled')?.value || 'true') === 'true';

    if (!username) {
      toast(t('Username wajib diisi'), 'error');
      return { ok: false };
    }
    if (mode === 'create' && password.length < 4) {
      toast(t('Password minimal 4 karakter'), 'error');
      return { ok: false };
    }
    if (mode === 'edit' && password && password.length < 4) {
      toast(t('Password minimal 4 karakter'), 'error');
      return { ok: false };
    }

    const payload = {
      display_name: displayName,
      role,
      enabled,
    };
    if (password) payload.password = password;

    let result;
    if (mode === 'edit') {
      result = await api(`/api/users/${encodeURIComponent(username)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      });
    } else {
      payload.username = username;
      payload.password = password;
      result = await api('/api/users', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    }

    if (!result.ok) {
      toast(result.error || t('Gagal menyimpan akun'), 'error');
      return result;
    }

    toast(mode === 'edit'
      ? t('Akun {username} diperbarui', { username })
      : t('Akun {username} ditambahkan', { username }));
    resetUserForm();
    const auth = await checkAuth();
    if (!auth?.auth_enabled || auth?.authenticated) {
      await refresh();
    }
    return result;
  },

  'delete-user': async (el) => {
    const username = el.dataset.username || '';
    if (!username) return;
    if (!confirm(t('Yakin hapus akun "{username}"?', { username }))) return;

    const result = await api(`/api/users/${encodeURIComponent(username)}`, {
      method: 'DELETE',
    });
    if (!result.ok) {
      toast(result.error || t('Gagal menghapus akun'), 'error');
      return;
    }
    toast(t('Akun {username} dihapus', { username }));
    await refresh();
  },
};
