import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';

export function renderDiagTab({ device, pmap, editCell }) {
  const pingPath = device.data_model === 'TR-181'
    ? 'Device.IP.Diagnostics.IPPing'
    : 'InternetGatewayDevice.IPPingDiagnostics';
  const timePath = device.data_model === 'TR-181' ? 'Device.Time' : 'InternetGatewayDevice.Time';
  const rootPrefix = device.data_model === 'TR-181' ? 'Device.' : 'InternetGatewayDevice.';
  const ntpStatus = pmap[timePath + '.Status'] || '';
  const ntpSynced = ntpStatus.toLowerCase() === 'synchronized';

  return `
    <div class="subpanel">
      <h4 class="mb-10">Ping test dari modem ONT</h4>
      <div class="row-wrap">
        <input
          id="pg_host"
          class="mono input-host"
          value="${esc(pmap[pingPath + '.Host'] || '8.8.8.8')}"
          placeholder="8.8.8.8 atau IP gateway">
        <input
          id="pg_cnt"
          class="input-narrow"
          type="number"
          value="4"
          min="1"
          max="10"
          aria-label="Jumlah ping">
        <button type="button" class="btn btn-sm" data-action="run-ping" data-id="${esc(device.id)}">
          ${icon('play', 'icon-sm')} Jalankan ping
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="full-scan-device" data-id="${esc(device.id)}">
          ${icon('scan', 'icon-sm')} Full scan root (${esc(rootPrefix)})
        </button>
      </div>
    </div>

    <div class="table-wrap gap-bottom">
      <table>
        <tbody>
          <tr>
            <th class="w-210">Diagnostics State</th>
            <td class="mono"><strong>${esc(pmap[pingPath + '.DiagnosticsState'] || '-')}</strong></td>
            <th class="w-210">Target Host</th>
            <td class="mono">${esc(pmap[pingPath + '.Host'] || '-')}</td>
          </tr>
          <tr>
            <th>Success / Failure</th>
            <td class="mono">
              <span class="text-accent">${esc(pmap[pingPath + '.SuccessCount'] || '0')} OK</span>
              /
              <span class="text-danger">${esc(pmap[pingPath + '.FailureCount'] || '0')} gagal</span>
            </td>
            <th>Avg / Min / Max Latency</th>
            <td class="mono">
              <strong>${esc(pmap[pingPath + '.AverageResponseTime'] || '-')} ms</strong>
              (${esc(pmap[pingPath + '.MinimumResponseTime'] || '-')} / ${esc(pmap[pingPath + '.MaximumResponseTime'] || '-')} ms)
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <h4 class="mb-10">Waktu &amp; NTP server ONT</h4>
    <div class="table-wrap">
      <table>
        <tbody>
          <tr>
            <th class="w-210">Current Local Time</th>
            <td class="mono">${esc(pmap[timePath + '.CurrentLocalTime'] || '-')}</td>
            <th class="w-210">NTP Server 1</th>
            <td>${editCell(timePath + '.NTPServer1', pmap[timePath + '.NTPServer1'])}</td>
          </tr>
          <tr>
            <th>NTP Server 2</th>
            <td>${editCell(timePath + '.NTPServer2', pmap[timePath + '.NTPServer2'])}</td>
            <th>Local Time Zone</th>
            <td>${editCell(timePath + '.LocalTimeZoneName', pmap[timePath + '.LocalTimeZoneName'])}</td>
          </tr>
          <tr>
            <th>NTP Status</th>
            <td>
              ${ntpStatus
                ? `<span class="tag ${ntpSynced ? 'tag-on' : 'tag-warn'}">${esc(ntpStatus)}</span>`
                : '-'}
            </td>
            <th>NTP Enable</th>
            <td>${editCell(timePath + '.Enable', pmap[timePath + '.Enable'])}</td>
          </tr>
        </tbody>
      </table>
    </div>`;
}
