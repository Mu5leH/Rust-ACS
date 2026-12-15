import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import {
  bandBreakdownHtml,
  formatClientRate,
  getWifiSummary,
  shortBand,
} from '../derive.js';

export function renderWlanTab({ device, params, editCell }) {
  const wifi = getWifiSummary(params);
  const wlanMap = {};
  wifi.wlans.forEach((wlan) => {
    wlanMap[wlan.idx] = wlan;
  });

  for (let i = 1; i <= 4; i++) {
    if (!wlanMap[i]) {
      wlanMap[i] = {
        base: `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${i}`,
        idx: i,
        band: i >= 5 ? '5GHz' : '2.4GHz',
        enabled: false,
        ssid: '',
        leaves: { Enable: 'false', SSID: '', BeaconType: 'None' },
        synthetic: true,
      };
    }
  }

  const wlans = Object.values(wlanMap).sort((a, b) => a.idx - b.idx);
  const associated = wifi.associated;
  const bandSummary = bandBreakdownHtml(wifi.clientsByBand);

  const wlanRows = wlans.map((wlan) => {
    const passLeaf = wlan.leaves['PreSharedKey.1.KeyPassphrase'] !== undefined
      ? 'PreSharedKey.1.KeyPassphrase'
      : 'KeyPassphrase';
    const passValue = wlan.leaves[passLeaf] || '';

    return `
      <tr>
        <td>
          <strong>WLAN ${wlan.idx}</strong>
          <small class="muted"> ${esc(shortBand(wlan.band))}</small>
          ${wlan.synthetic ? '<span class="tag tag-warn">Belum aktif</span>' : ''}
        </td>
        <td>${editCell(wlan.base + '.Enable', wlan.leaves.Enable)}</td>
        <td>${editCell(wlan.base + '.SSID', wlan.leaves.SSID)}</td>
        <td>${editCell(wlan.base + '.' + passLeaf, passValue)}</td>
        <td>${editCell(wlan.base + '.BeaconType', wlan.leaves.BeaconType)}</td>
        <td>${editCell(wlan.base + '.Channel', wlan.leaves.Channel)}</td>
        <td>${editCell(wlan.base + '.TransmitPower', wlan.leaves.TransmitPower)}</td>
        <td class="mono">${esc(
          wlan.leaves.TotalAssociations
          || wlan.leaves.AssociatedDeviceNumberOfEntries
          || associated.filter((item) => item.wlan === wlan.idx).length
          || '0'
        )}</td>
        <td class="mono">${esc(wlan.leaves.BSSID || '-')}</td>
      </tr>`;
  }).join('');

  const hasHostFallback = associated.some((item) => item.fromHost);
  const assocRows = associated.map((item) => {
    const displayName = item.name || item.hostName || (item.fromHost ? 'Tanpa nama' : '-');
    const rssi = item.rssi !== '' ? `${item.rssi} dBm` : '-';
    const snr = item.snr !== '' ? `${item.snr} dB` : '-';

    return `
      <tr>
        <td><strong>${esc(displayName)}</strong></td>
        <td>
          <strong>${item.wlan != null ? `WLAN ${esc(item.wlan)}` : 'WiFi host'}</strong>
          <small class="muted">${esc(item.ssid || '-')} · ${esc(shortBand(item.radio))}</small>
        </td>
        <td class="mono">${esc(item.mac)}</td>
        <td class="mono">${esc(item.ip || '-')}</td>
        <td class="mono">${esc(rssi)}</td>
        <td class="mono">${esc(snr)}</td>
        <td class="mono">${esc(item.mode || '-')}</td>
        <td class="mono">${esc(formatClientRate(item.rate))}</td>
        <td>${item.isConnected ? '<span class="tag tag-on">Connected</span>' : esc(item.auth || '-')}</td>
      </tr>`;
  }).join('');

  const wlanOptions = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => `
    <option value="${n}" ${n === 2 ? 'selected' : ''}>WLAN ${n} (${n >= 5 ? '5GHz' : '2.4GHz'})</option>`).join('');

  return `
    <div class="row-between gap-bottom">
      <div>
        <strong>SSID / WLAN (${wlans.length} slot)</strong>
        <div class="muted fs-115 wlan-summary">
          <span>${wifi.activeWlans.length} SSID aktif · ${associated.length} client</span>
          ${bandSummary}
        </div>
      </div>
      <div class="row-wrap">
        <button type="button" class="btn btn-sm" data-action="toggle-panel" data-target="quickWlanBox">
          ${icon('zap', 'icon-sm')} Quick setup hotspot / SSID
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="refresh-device" data-id="${esc(device.id)}">
          ${icon('refresh', 'icon-sm')} Refresh WLAN
        </button>
      </div>
    </div>

    <div class="subpanel" id="quickWlanBox" hidden>
      <div class="row-between gap-bottom">
        <h4>Quick setup SSID / hotspot</h4>
        <button type="button" class="chip" data-action="fill-hotspot-preset">Preset hotspot WLAN 2 (terbuka)</button>
      </div>
      <div class="form-grid gap-bottom">
        <div class="field">
          <label for="qw_slot">Slot WLAN</label>
          <select id="qw_slot">${wlanOptions}</select>
        </div>
        <div class="field">
          <label for="qw_en">Status</label>
          <select id="qw_en">
            <option value="true">Aktif</option>
            <option value="false">Nonaktif</option>
          </select>
        </div>
        <div class="field">
          <label for="qw_ssid">Nama SSID</label>
          <input id="qw_ssid" placeholder="mis. HOTSPOT-ONT">
        </div>
        <div class="field">
          <label for="qw_sec">Security (BeaconType)</label>
          <select id="qw_sec">
            <option value="None">None (Open / hotspot voucher)</option>
            <option value="WPAand11i">WPA/WPA2-PSK (WPAand11i)</option>
            <option value="11i">WPA2-PSK (11i)</option>
            <option value="Basic">Basic (Open ZTE lama)</option>
          </select>
        </div>
        <div class="field">
          <label for="qw_pass">Password (kosongkan jika open)</label>
          <input id="qw_pass" class="mono" placeholder="Minimal 8 karakter">
        </div>
      </div>
      <div class="row-wrap">
        <button type="button" class="btn btn-sm" data-action="submit-quick-wlan" data-id="${esc(device.id)}">
          Terapkan &amp; Summon
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="toggle-panel" data-target="quickWlanBox">
          Tutup
        </button>
      </div>
    </div>

    <div class="table-wrap gap-bottom">
      <table>
        <thead>
          <tr>
            <th>Slot</th>
            <th>Enable</th>
            <th>SSID Name</th>
            <th>Password (KeyPassphrase)</th>
            <th>Security (BeaconType)</th>
            <th>Channel</th>
            <th>TX Power</th>
            <th>Clients</th>
            <th>BSSID</th>
          </tr>
        </thead>
        <tbody>
          ${wlans.length === 0
            ? '<tr><td colspan="9" class="empty-state">Belum ada slot WLAN. Refresh perangkat untuk menarik data.</td></tr>'
            : wlanRows}
        </tbody>
      </table>
    </div>

    <h4 class="mb-10">Perangkat WiFi terhubung (${associated.length})</h4>
    ${hasHostFallback
      ? '<div class="muted fs-115 gap-bottom">RSSI, SNR, mode, dan rate tidak tersedia dari perangkat ini karena ONT hanya mengirim daftar host WiFi (bukan subtree AssociatedDevice).</div>'
      : ''}
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Nama Client</th>
            <th>SSID / Band</th>
            <th>MAC Address</th>
            <th>IP Address</th>
            <th>RSSI</th>
            <th>SNR</th>
            <th>Mode</th>
            <th>Rate</th>
            <th>Auth State</th>
          </tr>
        </thead>
        <tbody>
          ${associated.length === 0
            ? '<tr><td colspan="9" class="empty-state">Tidak ada perangkat WiFi terhubung saat ini.</td></tr>'
            : assocRows}
        </tbody>
      </table>
    </div>`;
}
