import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { t } from '../../../core/i18n.js';

function roleLabel(role) {
  if (role === 'admin') return t('Admin');
  if (role === 'operator') return t('Operator');
  return t('Viewer');
}

export function renderUsersSection(users, currentUsername) {
  const rows = users.map((user) => {
    const isSelf = user.username === currentUsername;
    return `
      <tr>
        <td>
          <strong>${esc(user.username)}</strong>
          ${isSelf ? `<span class="tag tag-info">${t('Akun Anda')}</span>` : ''}
        </td>
        <td>${esc(user.display_name || '-')}</td>
        <td><span class="tag ${user.role === 'admin' ? 'tag-on' : 'tag-info'}">${esc(roleLabel(user.role))}</span></td>
        <td><span class="tag ${user.enabled ? 'tag-on' : 'tag-warn'}">${user.enabled ? t('Aktif') : t('Nonaktif')}</span></td>
        <td class="cell-actions">
          <div class="row row-actions">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              title="${t('Edit akun')}"
              data-action="edit-user"
              data-username="${esc(user.username)}">
              ${icon('edit', 'icon-sm')}
            </button>
            <button
              type="button"
              class="btn btn-ghost btn-sm btn-danger-ghost"
              title="${t('Hapus akun')}"
              data-action="delete-user"
              data-username="${esc(user.username)}"
              ${isSelf ? 'disabled' : ''}>
              ${icon('trash', 'icon-sm')}
            </button>
          </div>
        </td>
      </tr>`;
  }).join('');

  return `
    <section class="panel settings-span-12">
      <div class="panel-head">
        <div>
          <h2>${t('Akun & role')}</h2>
          <p>${t('Kelola multi akun untuk akses panel UI beserta hak aksesnya.')}</p>
        </div>
      </div>

      <div class="panel-body">
        <div class="settings-pair">
          <div class="settings-block">
            <span class="section-label" id="userFormTitle">${t('Tambah akun')}</span>
            <input type="hidden" id="user_form_mode" value="create">
            <div class="form-grid">
              <div class="field">
                <label for="user_username">${t('Username')}</label>
                <input id="user_username" class="mono" autocomplete="off" placeholder="contoh: operator1">
              </div>
              <div class="field">
                <label for="user_display">${t('Nama tampilan')}</label>
                <input id="user_display" autocomplete="off" placeholder="${t('Opsional')}">
              </div>
              <div class="field">
                <label for="user_password">${t('Password')}</label>
                <input id="user_password" type="password" autocomplete="new-password" placeholder="${t('Minimal 4 karakter')}">
                <p class="field-hint" id="user_password_hint">${t('Wajib untuk akun baru. Kosongkan saat edit jika tidak ingin mengubah password.')}</p>
              </div>
              <div class="field">
                <label for="user_role">${t('Role')}</label>
                <select id="user_role">
                  <option value="admin">${t('Admin')}</option>
                  <option value="operator">${t('Operator')}</option>
                  <option value="viewer" selected>${t('Viewer')}</option>
                </select>
              </div>
              <div class="field">
                <label for="user_enabled">${t('Status akun')}</label>
                <select id="user_enabled">
                  <option value="true" selected>${t('Aktif')}</option>
                  <option value="false">${t('Nonaktif')}</option>
                </select>
              </div>
            </div>
            <div class="settings-actions">
              <button type="button" class="btn btn-sm" data-action="save-user">
                ${icon('save', 'icon-sm')} ${t('Simpan akun')}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="reset-user-form">
                ${t('Reset form')}
              </button>
            </div>
          </div>

          <div class="settings-block">
            <span class="section-label">${t('Hak akses role')}</span>
            <ul class="check-list">
              <li><strong>${t('Admin')}</strong> — ${t('Akses penuh: perangkat, ACS, pengaturan, impor, dan kelola akun.')}</li>
              <li><strong>${t('Operator')}</strong> — ${t('Operasional perangkat, ACS, dan faults. Tidak dapat membuka pengaturan, impor, atau kelola akun.')}</li>
              <li><strong>${t('Viewer')}</strong> — ${t('Hanya melihat data dashboard, perangkat, ACS, dan faults tanpa mengubah apa pun.')}</li>
            </ul>
            <p class="field-hint">${t('Mengubah role, status, atau password akun akan mengakhiri sesi login akun tersebut.')}</p>
          </div>
        </div>

        <div class="table-wrap" style="margin-top:14px">
          <table>
            <thead>
              <tr>
                <th>${t('Username')}</th>
                <th>${t('Nama tampilan')}</th>
                <th>${t('Role')}</th>
                <th>${t('Status')}</th>
                <th>${t('Aksi')}</th>
              </tr>
            </thead>
            <tbody>
              ${users.length === 0
                ? `<tr><td colspan="5" class="empty-state">${t('Belum ada akun.')}</td></tr>`
                : rows}
            </tbody>
          </table>
        </div>
      </div>
    </section>`;
}
