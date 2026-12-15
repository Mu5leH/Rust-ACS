import { api } from '../core/api.js';
import { esc } from '../core/utils.js';

export async function renderProfiles(view) {
  const profiles = await api('/api/profiles');

  const rows = profiles.map((profile) => `
    <tr>
      <td><strong>${esc(profile.name)}</strong></td>
      <td><span class="tag tag-info">${esc(profile.id)}</span></td>
      <td class="wrap mono fs-11">${esc(profile.rx_power_paths.slice(0, 3).join(' · '))}</td>
      <td class="wrap mono fs-11">${esc(profile.vlan_paths.slice(0, 3).join(' · '))}</td>
    </tr>`).join('');

  view.innerHTML = `
    <div class="page profiles-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Profil vendor</h1>
          <p>Daftar profil parsing parameter optik dan VLAN yang terpasang untuk tiap vendor ONT.</p>
        </div>
        <div class="page-header-actions">
          <span class="page-count">${profiles.length} profil</span>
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
              </tr>
            </thead>
            <tbody>
              ${profiles.length === 0
                ? '<tr><td colspan="4" class="empty-state">Belum ada profil vendor terpasang.</td></tr>'
                : rows}
            </tbody>
          </table>
        </div>
      </section>
    </div>`;
}
