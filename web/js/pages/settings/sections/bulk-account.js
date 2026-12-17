import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { t } from '../../../core/i18n.js';

function targetOptions(profiles, selected) {
  const target = selected || 'online';
  return `
    <option value="online" ${target === 'online' ? 'selected' : ''}>${t('Hanya ONT online (< 10 menit)')}</option>
    <option value="all" ${target === 'all' ? 'selected' : ''}>${t('Semua ONT terdaftar (online + offline)')}</option>
    ${profiles.map((profile) => `
      <option value="${esc(profile.id)}" ${target === profile.id ? 'selected' : ''}>${t('Khusus vendor: {name}', { name: esc(profile.name) })}</option>`).join('')}`;
}

function renderRolePanel(role, settings, profiles) {
  const isSuper = role === 'super';
  const prefix = isSuper ? 'su' : 'ru';
  const enabled = (isSuper ? settings.bulk_superuser_enabled : settings.bulk_user_enabled) === 'true';
  const target = isSuper ? settings.bulk_superuser_target : settings.bulk_user_target;
  const username = isSuper ? settings.bulk_superuser_user : settings.bulk_user_user;
  const password = isSuper ? settings.bulk_superuser_pass : settings.bulk_user_pass;
  const auto = isSuper ? settings.bulk_superuser_auto : settings.bulk_user_auto;
  const roleTitle = isSuper ? t('SuperAdmin') : t('User Biasa');
  const roleDesc = isSuper ? t('Akun admin penuh web GUI ONT') : t('Akun pengguna biasa web GUI ONT');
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
          ${enabled ? t('Aktif') : t('Nonaktif')}
        </span>
      </div>

      <div class="form-grid mb-12">
        <div class="field">
          <label for="s_${prefix}_enabled">${t('Status fitur')}</label>
          <select id="s_${prefix}_enabled" data-change="${toggleAction}">
            <option value="false" ${!enabled ? 'selected' : ''}>${t('Nonaktif (terkunci aman)')}</option>
            <option value="true" ${enabled ? 'selected' : ''}>${t('Aktif - siap dijalankan')}</option>
          </select>
        </div>
        <div class="field">
          <label for="s_${prefix}_target">${t('Target perangkat ONU')}</label>
          <select id="s_${prefix}_target">${targetOptions(profiles, target)}</select>
        </div>
        <div class="field">
          <label for="s_${prefix}_user">${t('Username {role} baru (opsional)', { role: roleTitle })}</label>
          <input
            id="s_${prefix}_user"
            class="mono"
            placeholder="${t('Kosongkan jika hanya ubah password')}"
            value="${esc(username || '')}">
        </div>
        <div class="field">
          <label for="s_${prefix}_pass">${t('Password {role} baru', { role: roleTitle })}</label>
          <input
            id="s_${prefix}_pass"
            type="password"
            class="mono"
            placeholder="${t('Masukkan password {role} baru', { role: roleTitle })}"
            value="${esc(password || '')}">
        </div>
      </div>

      <div class="settings-actions-row">
        <div class="settings-options">
          <label class="checkbox-row">
            <input type="checkbox" id="s_${prefix}_auto" ${auto === 'true' ? 'checked' : ''}>
            <span>${t('<strong>Auto-terapkan saat ONT baru / reboot</strong> (BOOTSTRAP/BOOT)')}</span>
          </label>
          <label class="checkbox-row">
            <input type="checkbox" id="s_${prefix}_summon" checked>
            <span>${t('Langsung <strong>Summon</strong> ONT online di background')}</span>
          </label>
        </div>
        <div class="row-wrap">
          <button type="button" class="btn btn-ghost btn-sm" data-action="save-settings">
            ${icon('save', 'icon-sm')} ${t('Simpan')}
          </button>
          <button
            type="button"
            class="btn btn-sm"
            id="${buttonId}"
            data-action="${action}"
            ${enabled ? '' : 'disabled'}>
            ${icon('zap', 'icon-sm')} ${t('Jalankan massal')}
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
          <h2>${t('Ganti akun login ONT massal')}</h2>
          <p>${t('Pilih SuperAdmin atau User Biasa, lalu ubah username/password massal. Path TR-069 dideteksi otomatis untuk ZTE, Huawei, FiberHome, CIOT/ZICG, dan Nokia.')}</p>
        </div>
        <span class="tag tag-info">${t('2 role')}</span>
      </div>

      <div class="panel-body">
        <div class="bulk-role-switch" role="tablist" aria-label="${t('Jenis akun yang diubah')}">
          <button
            type="button"
            class="bulk-role-btn active"
            data-action="set-bulk-role"
            data-bulk-role-btn="super"
            role="tab"
            aria-selected="true">
            <span class="bulk-role-icon">${icon('key', 'icon-sm')}</span>
            <span><strong>${t('SuperAdmin')}</strong><small>${t('Admin penuh ONT')}</small></span>
          </button>
          <button
            type="button"
            class="bulk-role-btn"
            data-action="set-bulk-role"
            data-bulk-role-btn="user"
            role="tab"
            aria-selected="false">
            <span class="bulk-role-icon">${icon('user', 'icon-sm')}</span>
            <span><strong>${t('User Biasa')}</strong><small>${t('Akun pengguna ONT')}</small></span>
          </button>
        </div>

        ${renderRolePanel('super', settings, profiles)}
        ${renderRolePanel('user', settings, profiles)}
      </div>
    </section>`;
}
