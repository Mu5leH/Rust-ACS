import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';

function targetOptions(profiles, selected) {
  const target = selected || 'online';
  return `
    <option value="online" ${target === 'online' ? 'selected' : ''}>Hanya ONT online (&lt; 10 menit)</option>
    <option value="all" ${target === 'all' ? 'selected' : ''}>Semua ONT terdaftar (online + offline)</option>
    ${profiles.map((profile) => `
      <option value="${esc(profile.id)}" ${target === profile.id ? 'selected' : ''}>Khusus vendor: ${esc(profile.name)}</option>`).join('')}`;
}

function renderRolePanel(role, settings, profiles) {
  const isSuper = role === 'super';
  const prefix = isSuper ? 'su' : 'ru';
  const enabled = (isSuper ? settings.bulk_superuser_enabled : settings.bulk_user_enabled) === 'true';
  const target = isSuper ? settings.bulk_superuser_target : settings.bulk_user_target;
  const username = isSuper ? settings.bulk_superuser_user : settings.bulk_user_user;
  const password = isSuper ? settings.bulk_superuser_pass : settings.bulk_user_pass;
  const auto = isSuper ? settings.bulk_superuser_auto : settings.bulk_user_auto;
  const roleTitle = isSuper ? 'SuperAdmin' : 'User Biasa';
  const roleDesc = isSuper ? 'Akun admin penuh web GUI ONT' : 'Akun pengguna biasa web GUI ONT';
  const action = isSuper ? 'run-bulk-su' : 'run-bulk-ru';
  const buttonId = isSuper ? 'btnRunBulkSu' : 'btnRunBulkRu';
  const resultId = isSuper ? 'bulkSuResult' : 'bulkRuResult';
  const statusId = isSuper ? 'suStatusTag' : 'ruStatusTag';
  const toggleAction = isSuper ? 'toggle-bulk-su-state' : 'toggle-bulk-ru-state';

  return `
    <div class="bulk-role-panel" data-bulk-panel="${role}" ${isSuper ? '' : 'hidden'}>
      <div class="bulk-role-head">
        <div>
          <strong>${roleTitle}</strong>
          <small>${roleDesc}</small>
        </div>
        <span class="tag ${enabled ? 'tag-on' : 'tag-warn'}" id="${statusId}">
          ${enabled ? 'Aktif' : 'Nonaktif'}
        </span>
      </div>

      <div class="form-grid mb-12">
        <div class="field">
          <label for="s_${prefix}_enabled">Status fitur</label>
          <select id="s_${prefix}_enabled" data-change="${toggleAction}">
            <option value="false" ${!enabled ? 'selected' : ''}>Nonaktif (terkunci aman)</option>
            <option value="true" ${enabled ? 'selected' : ''}>Aktif - siap dijalankan</option>
          </select>
        </div>
        <div class="field">
          <label for="s_${prefix}_target">Target perangkat ONU</label>
          <select id="s_${prefix}_target">${targetOptions(profiles, target)}</select>
        </div>
        <div class="field">
          <label for="s_${prefix}_user">Username ${roleTitle} baru (opsional)</label>
          <input
            id="s_${prefix}_user"
            class="mono"
            placeholder="Kosongkan jika hanya ubah password"
            value="${esc(username || '')}">
        </div>
        <div class="field">
          <label for="s_${prefix}_pass">Password ${roleTitle} baru</label>
          <input
            id="s_${prefix}_pass"
            type="password"
            class="mono"
            placeholder="Masukkan password ${roleTitle} baru"
            value="${esc(password || '')}">
        </div>
      </div>

      <div class="settings-actions-row">
        <div class="settings-options">
          <label class="checkbox-row">
            <input type="checkbox" id="s_${prefix}_auto" ${auto === 'true' ? 'checked' : ''}>
            <span><strong>Auto-terapkan saat ONT baru / reboot</strong> (BOOTSTRAP/BOOT)</span>
          </label>
          <label class="checkbox-row">
            <input type="checkbox" id="s_${prefix}_summon" checked>
            <span>Langsung <strong>Summon</strong> ONT online di background</span>
          </label>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-ghost btn-sm" data-action="save-settings">
            ${icon('save', 'icon-sm')} Simpan
          </button>
          <button
            type="button"
            class="btn btn-sm"
            id="${buttonId}"
            data-action="${action}"
            ${enabled ? '' : 'disabled'}>
            ${icon('zap', 'icon-sm')} Jalankan massal
          </button>
        </div>
      </div>
      <div id="${resultId}" class="result-text"></div>
    </div>`;
}

export function renderBulkAccountSection(settings, profiles) {
  return `
    <section class="panel settings-span-6" data-bulk-account>
      <div class="panel-head">
        <div>
          <h2>Ganti akun login ONT massal</h2>
          <p>Pilih SuperAdmin atau User Biasa, lalu ubah username/password massal. Path TR-069 dideteksi otomatis untuk ZTE, Huawei, FiberHome, CIOT/ZICG, dan Nokia.</p>
        </div>
        <span class="tag tag-info">2 role</span>
      </div>

      <div class="panel-body">
        <div class="bulk-role-switch" role="tablist" aria-label="Jenis akun yang diubah">
          <button
            type="button"
            class="bulk-role-btn active"
            data-action="set-bulk-role"
            data-bulk-role-btn="super"
            role="tab"
            aria-selected="true">
            <span class="bulk-role-icon">${icon('key', 'icon-sm')}</span>
            <span><strong>SuperAdmin</strong><small>Admin penuh ONT</small></span>
          </button>
          <button
            type="button"
            class="bulk-role-btn"
            data-action="set-bulk-role"
            data-bulk-role-btn="user"
            role="tab"
            aria-selected="false">
            <span class="bulk-role-icon">${icon('user', 'icon-sm')}</span>
            <span><strong>User Biasa</strong><small>Akun pengguna ONT</small></span>
          </button>
        </div>

        ${renderRolePanel('super', settings, profiles)}
        ${renderRolePanel('user', settings, profiles)}
      </div>
    </section>`;
}
