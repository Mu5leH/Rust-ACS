import { esc } from '../../../core/utils.js';

export function renderVendorProfilesSection(profiles) {
  return `
    <section class="panel settings-span-12">
      <div class="panel-head">
        <div>
          <h2>Profil vendor terpasang</h2>
          <p>${profiles.length} profil siap dipakai untuk parsing parameter dan path TR-069 perangkat.</p>
        </div>
        <span class="tag tag-info">${profiles.length} profil</span>
      </div>
      <div class="panel-body">
        <div class="profile-grid">
          ${profiles.map((profile) => `
            <div class="profile-item">
              <div class="row-between mb-6">
                <strong class="wrap-anywhere">${esc(profile.name)}</strong>
                <span class="tag tag-info">${esc(profile.id)}</span>
              </div>
              ${profile.rx_power_paths.slice(0, 2).map((path) => `<code>${esc(path)}</code>`).join('')}
            </div>`).join('')}
        </div>
      </div>
    </section>`;
}
