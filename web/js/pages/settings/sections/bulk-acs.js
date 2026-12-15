import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';

function targetOptions(profiles, selected) {
  const target = selected || 'online';
  return `
    <option value="online" ${target === 'online' ? 'selected' : ''}>Hanya ONT online (&lt; 10 menit)</option>
    <option value="all" ${target === 'all' ? 'selected' : ''}>Semua ONT terdaftar</option>
    ${profiles.map((profile) => `
      <option value="${esc(profile.id)}" ${target === profile.id ? 'selected' : ''}>Khusus vendor: ${esc(profile.name)}</option>`).join('')}`;
}

export function renderBulkAcsSection(settings, profiles) {
  const enabled = settings.bulk_acs_url_enabled === 'true';

  return `
    <section class="panel settings-span-12">
      <div class="panel-head">
        <div>
          <h2>Ubah URL ACS massal</h2>
          <p>Ganti ManagementServer.URL (contoh <code>http://192.168.8.8:7547/</code>) ke banyak ONU sekaligus tanpa script provision.</p>
        </div>
        <span class="tag ${enabled ? 'tag-on' : 'tag-warn'}" id="acsUrlStatusTag">
          ${enabled ? 'Aktif' : 'Nonaktif'}
        </span>
      </div>

      <div class="panel-body">
        <div class="form-grid mb-12">
          <div class="field">
            <label for="s_acs_enabled">Status fitur ubah URL</label>
            <select id="s_acs_enabled" data-change="toggle-bulk-acs-state">
              <option value="false" ${!enabled ? 'selected' : ''}>Nonaktif (terkunci aman)</option>
              <option value="true" ${enabled ? 'selected' : ''}>Aktif - siap dijalankan</option>
            </select>
          </div>
          <div class="field">
            <label for="s_acs_url">URL ACS baru</label>
            <input id="s_acs_url" class="mono" placeholder="http://192.168.8.8:7547/" value="${esc(settings.bulk_acs_url || '')}">
          </div>
          <div class="field">
            <label for="s_acs_target">Target perangkat ONU</label>
            <select id="s_acs_target">${targetOptions(profiles, settings.bulk_acs_url_target)}</select>
          </div>
          <div class="field">
            <label for="s_acs_user">ACS username / password (opsional)</label>
            <div class="row">
              <input id="s_acs_user" class="mono" placeholder="Username" value="${esc(settings.bulk_acs_user || '')}">
              <input id="s_acs_pass" type="password" class="mono" placeholder="Password" value="${esc(settings.bulk_acs_pass || '')}">
            </div>
          </div>
        </div>

        <div class="settings-actions-row">
          <div class="settings-options">
            <label class="checkbox-row">
              <input type="checkbox" id="s_acs_auto" ${settings.bulk_acs_url_auto === 'true' ? 'checked' : ''}>
              <span><strong>Auto-terapkan saat ONT Inform</strong> (jika URL masih berbeda)</span>
            </label>
            <label class="checkbox-row">
              <input type="checkbox" id="s_acs_summon" checked>
              <span>Langsung <strong>Summon</strong> di background</span>
            </label>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn btn-ghost btn-sm" data-action="save-settings">
              ${icon('save', 'icon-sm')} Simpan pengaturan
            </button>
            <button
              type="button"
              class="btn btn-sm"
              id="btnRunBulkAcs"
              data-action="run-bulk-acs"
              ${enabled ? '' : 'disabled'}>
              ${icon('zap', 'icon-sm')} Jalankan perubahan massal
            </button>
          </div>
        </div>
        <div id="bulkAcsResult" class="result-text"></div>
      </div>
    </section>`;
}
