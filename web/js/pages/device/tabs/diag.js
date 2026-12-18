import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { t } from '../../../core/i18n.js';

export function renderDiagTab({ device, pmap, editCell }) {
  const pingPath = device.data_model === 'TR-181'
    ? 'Device.IP.Diagnostics.IPPing'
    : 'InternetGatewayDevice.IPPingDiagnostics';
  const timePath = device.data_model === 'TR-181' ? 'Device.Time' : 'InternetGatewayDevice.Time';
  const routePath = device.data_model === 'TR-181'
    ? 'Device.IP.Diagnostics.TraceRoute'
    : 'InternetGatewayDevice.TraceRouteDiagnostics';
  const rootPrefix = device.data_model === 'TR-181' ? 'Device.' : 'InternetGatewayDevice.';
  const ntpStatus = pmap[timePath + '.Status'] || '';
  const ntpSynced = ntpStatus.toLowerCase() === 'synchronized';
  const savedCount = parseInt(pmap[pingPath + '.NumberOfRepetitions'] || '4', 10);
  const pingCount = Number.isFinite(savedCount) ? Math.min(100, Math.max(1, savedCount)) : 4;
  const routeData = pmap[routePath + '.RouteData'] || '';
  const routeHops = parseInt(pmap[routePath + '.MaxHopCount'] || '30', 10) || 30;
  const routeTries = parseInt(pmap[routePath + '.NumberOfTries'] || '3', 10) || 3;
  const routeTimeout = parseInt(pmap[routePath + '.Timeout'] || '5000', 10) || 5000;

  return `
    <div class="subpanel">
      <h4 class="mb-10">${t('Ping test dari modem ONT')}</h4>
      <div class="row-wrap">
        <input
          id="pg_host"
          class="mono input-host"
          value="${esc(pmap[pingPath + '.Host'] || '8.8.8.8')}"
          placeholder="${t('8.8.8.8 atau IP gateway')}">
        <input
          id="pg_cnt"
          class="input-narrow"
          type="number"
          value="${pingCount}"
          min="1"
          max="100"
          aria-label="${t('Jumlah ping')}">
        <button type="button" class="btn btn-sm" data-action="run-ping" data-id="${esc(device.id)}">
          ${icon('play', 'icon-sm')} ${t('Jalankan ping')}
        </button>
        <button type="button" class="btn btn-ghost btn-sm" data-action="full-scan-device" data-id="${esc(device.id)}">
          ${icon('scan', 'icon-sm')} ${t('Full scan root ({prefix})', { prefix: esc(rootPrefix) })}
        </button>
      </div>
    </div>

    <div class="table-wrap gap-bottom">
      <table>
        <tbody>
          <tr>
            <th class="w-210">${t('Diagnostics State')}</th>
            <td class="mono"><strong>${esc(pmap[pingPath + '.DiagnosticsState'] || '-')}</strong></td>
            <th class="w-210">${t('Target Host')}</th>
            <td class="mono">${esc(pmap[pingPath + '.Host'] || '-')}</td>
          </tr>
          <tr>
            <th>${t('Success / Failure')}</th>
            <td class="mono">
              <span class="text-accent">${t('{count} OK', { count: esc(pmap[pingPath + '.SuccessCount'] || '0') })}</span>
              /
              <span class="text-danger">${t('{count} gagal', { count: esc(pmap[pingPath + '.FailureCount'] || '0') })}</span>
            </td>
            <th>${t('Avg / Min / Max Latency')}</th>
            <td class="mono">
              <strong>${esc(pmap[pingPath + '.AverageResponseTime'] || '-')} ms</strong>
              (${esc(pmap[pingPath + '.MinimumResponseTime'] || '-')} / ${esc(pmap[pingPath + '.MaximumResponseTime'] || '-')} ms)
            </td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="subpanel mt-14">
      <h4 class="mb-10">${t('Traceroute dari modem ONT')}</h4>
      <div class="row-wrap">
        <input
          id="tr_host"
          class="mono input-host"
          value="${esc(pmap[routePath + '.Host'] || '8.8.8.8')}"
          placeholder="${t('Host tujuan traceroute')}">
        <input
          id="tr_hops"
          class="input-narrow"
          type="number"
          min="1"
          max="64"
          value="${esc(routeHops)}"
          title="${t('Max Hop Count')}"
          aria-label="${t('Max Hop Count')}">
        <input
          id="tr_tries"
          class="input-narrow"
          type="number"
          min="1"
          max="10"
          value="${esc(routeTries)}"
          title="${t('Jumlah percobaan per hop')}"
          aria-label="${t('Jumlah percobaan per hop')}">
        <input
          id="tr_timeout"
          class="input-narrow"
          type="number"
          min="500"
          max="60000"
          step="500"
          value="${esc(routeTimeout)}"
          title="${t('Timeout (ms)')}"
          aria-label="${t('Timeout (ms)')}">
        <button type="button" class="btn btn-sm" data-action="run-traceroute" data-id="${esc(device.id)}">
          ${icon('play', 'icon-sm')} ${t('Jalankan traceroute')}
        </button>
      </div>
      <div class="table-wrap mt-12">
        <table>
          <tbody>
            <tr>
              <th class="w-210">${t('Diagnostics State')}</th>
              <td class="mono"><strong>${esc(pmap[routePath + '.DiagnosticsState'] || '-')}</strong></td>
              <th class="w-210">${t('Target Host')}</th>
              <td class="mono">${esc(pmap[routePath + '.Host'] || '-')}</td>
            </tr>
            <tr>
              <th>${t('Max Hop Count')}</th>
              <td class="mono">${esc(pmap[routePath + '.MaxHopCount'] || '-')}</td>
              <th>${t('Jumlah percobaan per hop')}</th>
              <td class="mono">${esc(pmap[routePath + '.NumberOfTries'] || '-')}</td>
            </tr>
            <tr>
              <th>${t('Timeout (ms)')}</th>
              <td class="mono">${esc(pmap[routePath + '.Timeout'] || '-')}</td>
              <th>${t('Route Data')}</th>
              <td class="mono detail-break">${routeData ? `<pre class="diag-pre">${esc(routeData)}</pre>` : '-'}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>

    <h4 class="mb-10 mt-14">${t('Waktu & NTP server ONT')}</h4>
    <div class="table-wrap">
      <table>
        <tbody>
          <tr>
            <th class="w-210">${t('Current Local Time')}</th>
            <td class="mono">${esc(pmap[timePath + '.CurrentLocalTime'] || '-')}</td>
            <th class="w-210">${t('NTP Server 1')}</th>
            <td>${editCell(timePath + '.NTPServer1', pmap[timePath + '.NTPServer1'])}</td>
          </tr>
          <tr>
            <th>${t('NTP Server 2')}</th>
            <td>${editCell(timePath + '.NTPServer2', pmap[timePath + '.NTPServer2'])}</td>
            <th>${t('Local Time Zone')}</th>
            <td>${editCell(timePath + '.LocalTimeZoneName', pmap[timePath + '.LocalTimeZoneName'])}</td>
          </tr>
          <tr>
            <th>${t('NTP Status')}</th>
            <td>
              ${ntpStatus
                ? `<span class="tag ${ntpSynced ? 'tag-on' : 'tag-warn'}">${esc(ntpStatus)}</span>`
                : '-'}
            </td>
            <th>${t('NTP Enable')}</th>
            <td>${editCell(timePath + '.Enable', pmap[timePath + '.Enable'])}</td>
          </tr>
        </tbody>
      </table>
    </div>`;
}
