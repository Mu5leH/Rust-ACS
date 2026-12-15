import { esc } from '../../../core/utils.js';

export function renderVendorProfilesSection(profiles) {
  return `
    <section class="panel settings-span-12">
      <details class="profiles-disclosure">
        <summary>
          <span>
            <strong>Profil vendor terpasang</strong>
            <small>${profiles.length} profil siap dipakai untuk parsing parameter</small>
          </span>
        </summary>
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
      </details>
    </section>`;
}
