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

export function renderBulkUserSection(settings, profiles) {
  const enabled = settings.bulk_user_enabled === 'true';

  return `
    <section class="panel settings-span-12">
      <div class="panel-head">
        <div>
          <h2>Ganti User Biasa massal</h2>
          <p>Ubah username/password akun user biasa web GUI modem secara massal. Path TR-069 dideteksi otomatis untuk ZTE, Huawei, FiberHome, CIOT/ZICG, dan Nokia.</p>
        </div>
        <span class="tag ${enabled ? 'tag-on' : 'tag-warn'}" id="ruStatusTag">
          ${enabled ? 'Aktif' : 'Nonaktif'}
        </span>
      </div>

      <div class="panel-body">
        <div class="form-grid mb-12">
          <div class="field">
            <label for="s_ru_enabled">Status fitur massal</label>
            <select id="s_ru_enabled" data-change="toggle-bulk-ru-state">
              <option value="false" ${!enabled ? 'selected' : ''}>Nonaktif (terkunci aman)</option>
              <option value="true" ${enabled ? 'selected' : ''}>Aktif - siap dijalankan</option>
            </select>
          </div>
          <div class="field">
            <label for="s_ru_target">Target perangkat ONU</label>
            <select id="s_ru_target">${targetOptions(profiles, settings.bulk_user_target)}</select>
          </div>
          <div class="field">
            <label for="s_ru_user">Username User Biasa baru (opsional)</label>
            <input id="s_ru_user" class="mono" placeholder="Kosongkan jika hanya ubah password" value="${esc(settings.bulk_user_user || '')}">
          </div>
          <div class="field">
            <label for="s_ru_pass">Password User Biasa baru</label>
            <input id="s_ru_pass" type="password" class="mono" placeholder="Masukkan password User Biasa baru" value="${esc(settings.bulk_user_pass || '')}">
          </div>
        </div>

        <div class="settings-actions-row">
          <div class="settings-options">
            <label class="checkbox-row">
              <input type="checkbox" id="s_ru_auto" ${settings.bulk_user_auto === 'true' ? 'checked' : ''}>
              <span><strong>Auto-terapkan saat ONT baru / reboot</strong> (BOOTSTRAP/BOOT)</span>
            </label>
            <label class="checkbox-row">
              <input type="checkbox" id="s_ru_summon" checked>
              <span>Langsung <strong>Summon</strong> ONT online di background</span>
            </label>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-action="save-settings">
              ${icon('save', 'icon-sm')} Simpan pengaturan
            </button>
            <button
              type="button"
              class="btn btn-sm"
              id="btnRunBulkRu"
              data-action="run-bulk-ru"
              ${enabled ? '' : 'disabled'}>
              ${icon('zap', 'icon-sm')} Jalankan ganti massal
            </button>
          </div>
        </div>
        <div id="bulkRuResult" class="result-text"></div>
      </div>
    </section>`;
}
