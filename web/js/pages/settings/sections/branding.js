import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';

export function renderBrandingSection(settings) {
  const authOn = settings.auth_enabled === 'true';

  return `
    <section class="panel settings-span-6">
      <div class="panel-head">
        <div>
          <h2>Identitas aplikasi</h2>
          <p>Nama dan subjudul yang tampil di panel.</p>
        </div>
      </div>
      <div class="panel-body">
        <div class="form-grid">
          <div class="field">
            <label for="s_brand_name">Nama brand</label>
            <input id="s_brand_name" value="${esc(settings.brand_name || 'Rust-ACS')}">
          </div>
          <div class="field">
            <label for="s_brand_subtitle">Subjudul brand</label>
            <input id="s_brand_subtitle" value="${esc(settings.brand_subtitle || 'Panel administrasi')}">
          </div>
        </div>
        <p class="field-hint">Nama brand tampil sekali di navigasi atas. Subjudul dipakai bila tidak mengulang kata pada nama brand.</p>
        <div class="settings-actions">
          <button type="button" class="btn btn-sm" data-action="save-settings">
            ${icon('save', 'icon-sm')} Simpan branding
          </button>
        </div>
      </div>
    </section>

    <section class="panel settings-span-6">
      <div class="panel-head">
        <div>
          <h2>Logo &amp; akses admin</h2>
          <p>Ganti logo panel (PNG/JPG/WebP) dan atur kredensial login.</p>
        </div>
      </div>
      <div class="panel-body">
        <div class="settings-pair">
          <div class="settings-block">
            <span class="section-label">Logo panel</span>
            <div class="field mb-8">
              <input type="file" id="logoFile" accept="image/png,image/jpeg,image/webp" aria-label="Upload logo custom">
            </div>
            <div class="row">
              <button type="button" class="btn btn-sm" data-action="upload-logo">Upload</button>
              <button type="button" class="btn btn-ghost btn-sm" data-action="reset-logo">Reset</button>
            </div>
            <p class="field-hint">Hanya PNG, JPG, atau WebP maksimal 2MB. Logo otomatis diperkecil &amp; dikompres (maks 256&times;256 px). SVG tidak diizinkan.</p>
          </div>

          <div class="settings-block">
            <span class="section-label">Login admin</span>
            <div class="field mb-8">
              <label for="s_auth_enabled">Wajib login admin</label>
              <select id="s_auth_enabled">
                <option value="true" ${authOn ? 'selected' : ''}>Aktif</option>
                <option value="false" ${!authOn ? 'selected' : ''}>Nonaktif</option>
              </select>
            </div>
            <div class="field mb-8">
              <label for="s_admin_user">Username admin</label>
              <input id="s_admin_user" value="${esc(settings.admin_user || 'admin')}">
            </div>
            <div class="field mb-10">
              <label for="s_admin_pass">Password admin</label>
              <input id="s_admin_pass" type="password" autocomplete="new-password" value="${esc(settings.admin_pass || 'admin123')}">
              <p class="field-hint">Mengganti username/password admin akan mengakhiri semua sesi login lama.</p>
            </div>
            <button type="button" class="btn btn-sm" data-action="save-settings">
              ${icon('save', 'icon-sm')} Simpan pengaturan
            </button>
          </div>
        </div>
      </div>
    </section>`;
}
