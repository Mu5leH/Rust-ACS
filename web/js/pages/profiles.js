import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { esc } from '../core/utils.js';
import {
  renderVendorDialog,
  setVendorProfilesCache,
} from '../core/vendor-ui.js';

export async function renderProfiles(view) {
  const profiles = await api('/api/profiles');
  setVendorProfilesCache(profiles);

  const rows = profiles.map((profile) => `
    <tr>
      <td><strong>${esc(profile.name)}</strong></td>
      <td><span class="tag tag-info">${esc(profile.id)}</span></td>
      <td class="wrap mono fs-11">${esc((profile.rx_power_paths || []).slice(0, 3).join(' · '))}</td>
      <td class="wrap mono fs-11">${esc((profile.vlan_paths || []).slice(0, 3).join(' · '))}</td>
      <td class="cell-actions">
        <div class="row row-actions">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            title="Edit vendor"
            aria-label="Edit vendor ${esc(profile.name)}"
            data-action="open-vendor-dialog"
            data-id="${esc(profile.id)}">
            ${icon('edit', 'icon-sm')}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-danger-ghost"
            title="Hapus vendor"
            aria-label="Hapus vendor ${esc(profile.name)}"
            data-action="delete-vendor-profile"
            data-id="${esc(profile.id)}"
            data-name="${esc(profile.name)}">
            ${icon('trash', 'icon-sm')}
          </button>
        </div>
      </td>
    </tr>`).join('');

  view.innerHTML = `
    <div class="page profiles-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Profil vendor</h1>
          <p>Daftar profil parsing parameter optik dan VLAN yang terpasang untuk tiap vendor ONT. Perubahan disimpan di database.</p>
        </div>
        <div class="page-header-actions">
          <span class="page-count">${profiles.length} profil</span>
          <button type="button" class="btn btn-sm" data-action="open-vendor-dialog">
            ${icon('plus', 'icon-sm')} Tambah vendor
          </button>
        </div>
      </header>

      <section class="panel panel-flush">
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama profil</th>
                <th>ID</th>
                <th>Path RX Power</th>
                <th>Path VLAN</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              ${profiles.length === 0
                ? '<tr><td colspan="5" class="empty-state">Belum ada profil vendor terpasang.</td></tr>'
                : rows}
            </tbody>
          </table>
        </div>
      </section>
      ${renderVendorDialog()}
    </div>`;
}
