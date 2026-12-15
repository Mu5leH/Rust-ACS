import { api } from '../../core/api.js';
import { renderAutoRefreshSection } from './sections/auto-refresh.js';
import { renderOpticalThresholdsSection } from './sections/optical-thresholds.js';
import { renderBrandingSection } from './sections/branding.js';
import { renderSecurityAuthSection } from './sections/security-auth.js';
import { renderBulkAcsSection } from './sections/bulk-acs.js';
import { renderBulkSuperuserSection } from './sections/bulk-superuser.js';
import { renderBulkUserSection } from './sections/bulk-user.js';
import { renderVendorProfilesSection } from './sections/vendor-profiles.js';

export async function renderSettings(view) {
  const [settings, profiles] = await Promise.all([
    api('/api/settings'),
    api('/api/profiles'),
  ]);

  view.innerHTML = `
    <div class="page settings-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Konfigurasi</h1>
          <p>Atur perilaku ACS, identitas aplikasi, akses admin, dan operasi massal perangkat.</p>
        </div>
      </header>

      <div class="settings-layout">
        ${renderAutoRefreshSection(settings)}
        ${renderOpticalThresholdsSection(settings)}
        ${renderSecurityAuthSection(settings)}
        ${renderBrandingSection(settings)}
        ${renderBulkAcsSection(settings, profiles)}
        ${renderBulkSuperuserSection(settings, profiles)}
        ${renderBulkUserSection(settings, profiles)}
        ${renderVendorProfilesSection(profiles)}
      </div>
    </div>`;
}
