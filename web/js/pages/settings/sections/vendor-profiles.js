import { icon } from '../../../core/icons.js';
import { esc } from '../../../core/utils.js';
import {
  renderVendorDialog,
  setVendorProfilesCache,
} from '../../../core/vendor-ui.js';

function renderVendorProfileItem(profile) {
  const rxPaths = Array.isArray(profile.rx_power_paths) ? profile.rx_power_paths : [];
  const matchCount = (profile.match_manufacturers?.length || 0)
    + (profile.match_models?.length || 0)
    + (profile.match_ouis?.length || 0);

  return `
    <div class="profile-item vendor-profile-item">
      <div class="vendor-profile-head">
        <div class="vendor-profile-title">
          <strong class="wrap-anywhere">${esc(profile.name)}</strong>
          <span class="tag tag-info">${esc(profile.id)}</span>
        </div>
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
      </div>
      ${rxPaths.slice(0, 2).map((path) => `<code>${esc(path)}</code>`).join('')}
      <div class="vendor-profile-meta">
        <span>${matchCount} pola cocok</span>
        <span>${rxPaths.length} path RX</span>
        <span>${profile.vlan_paths?.length || 0} path VLAN</span>
      </div>
    </div>`;
}

export function renderVendorProfilesSection(profiles) {
  setVendorProfilesCache(profiles);

  return `
    <section class="panel settings-span-12">
      <div class="panel-head">
        <div>
          <h2>Profil vendor terpasang</h2>
          <p>${profiles.length} profil siap dipakai untuk parsing parameter dan path TR-069 perangkat. Perubahan disimpan di database.</p>
        </div>
        <div class="row-wrap">
          <span class="tag tag-info">${profiles.length} profil</span>
          <button type="button" class="btn btn-sm" data-action="open-vendor-dialog">
            ${icon('plus', 'icon-sm')} Tambah vendor
          </button>
        </div>
      </div>
      <div class="panel-body">
        ${profiles.length === 0
          ? '<p class="empty-state">Belum ada profil vendor terpasang.</p>'
          : `<div class="profile-grid">
              ${profiles.map(renderVendorProfileItem).join('')}
            </div>`}
      </div>
    </section>
    ${renderVendorDialog()}`;
}
