import { esc, formatUptime } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { state } from '../../../core/state.js';
import {
  bandBreakdownHtml,
  formatDbm,
  isPortMappingEnabled,
  rxQuality,
  shortBand,
} from '../derive.js';

function formatMetric(value, unit, digits = 2) {
  if (value === null || value === undefined || Number.isNaN(Number(value))) return '-';
  return `${Number(value).toFixed(digits)} ${unit}`;
}

function infoRow(label, valueHtml, valueClass = '') {
  return `
    <div class="detail-info-row">
      <span class="detail-info-label">${esc(label)}</span>
      <span class="detail-info-value ${valueClass}">${valueHtml || '-'}</span>
    </div>`;
}

function renderSection(section, title, iconName, body) {
  const expanded = state.detailSections[section] !== false;
  return `
    <section class="detail-section">
      <button
        type="button"
        class="detail-section-toggle"
        data-action="toggle-detail-section"
        data-section="${section}"
        aria-expanded="${expanded}">
        <span class="detail-section-label">
          <span class="detail-section-icon">${icon(iconName, 'icon-sm')}</span>
          <span>${esc(title)}</span>
        </span>
        <span class="detail-section-chevron ${expanded ? 'open' : ''}">
          ${icon('chevron', 'icon-sm')}
        </span>
      </button>
      <div
        class="detail-section-body"
        id="detail-section-${section}"
        ${expanded ? '' : 'hidden'}>
        ${body}
      </div>
    </section>`;
}

export function renderSummaryTab({
  device,
  pmap,
  editCell,
  webIp,
  optical,
  primaryVlan,
  portMappings,
  wifi,
  thresholds,
}) {
  const informPath = device.data_model === 'TR-181'
    ? 'Device.ManagementServer.PeriodicInformInterval'
    : 'InternetGatewayDevice.ManagementServer.PeriodicInformInterval';

  const quality = rxQuality(optical.rx, thresholds);
  const qualityTone = quality.className === 'tag-on'
    ? 'good'
    : quality.className === 'tag-warn'
      ? 'warn'
      : 'bad';
  const rxValue = optical.rx != null
    ? `<span class="detail-rx-value">${esc(formatDbm(optical.rx))}</span>
       <span class="tag ${quality.className}">${esc(quality.label)}</span>`
    : '<span class="tag tag-warn">N/A</span>';

  const ponStatus = optical.ponStatus || '';
  const ponIsUp = ponStatus.toLowerCase() === 'up' || ponStatus.toLowerCase() === 'connected';
  const activeMappings = portMappings.filter(isPortMappingEnabled);
  const mappingNames = activeMappings
    .map((mapping) => mapping.leaves['X_ZTE-COM_Name'] || mapping.leaves.PortMappingDescription)
    .filter(Boolean);
  const mappingSummary = activeMappings.length > 0
    ? `${activeMappings.length} aktif${mappingNames.length ? ` · ${mappingNames.join(', ')}` : ''}`
    : '-';

  const activeSsidTags = wifi.activeWlans.length > 0
    ? wifi.activeWlans.map((wlan) => `
        <span class="detail-tag">
          WLAN ${wlan.idx} · ${esc(wlan.ssid)} · ${esc(shortBand(wlan.band))}
        </span>`).join('')
    : '<span class="muted">-</span>';

  const bandSummary = bandBreakdownHtml(wifi.clientsByBand);
  const vlanValue = primaryVlan.value
    ? `${editCell(primaryVlan.path, primaryVlan.value)} <span class="detail-inline-note">WAN utama</span>`
    : '-';

  const deviceInfoBody = `
    ${infoRow('Device ID', `<span class="mono detail-break">${esc(device.id)}</span>`)}
    ${infoRow('Serial Number', `<span class="mono">${esc(device.serial_number || '-')}</span>`)}
    ${infoRow('Product Class', esc(device.product_class || '-'))}
    ${infoRow('Model Name', `<strong>${esc(device.model_name || '-')}</strong>`)}
    ${infoRow('OUI', `<span class="mono">${esc(device.oui || '-')}</span>`)}
    ${infoRow('Manufacturer', esc(device.manufacturer || '-'))}
    ${infoRow('Hardware Version', `<span class="mono">${esc(device.hardware_version || '-')}</span>`)}
    ${infoRow('Software Version', `<span class="mono">${esc(device.software_version || '-')}</span>`)}
    ${infoRow('WAN MAC', `<span class="mono">${esc(device.wan_mac || '-')}</span>`)}
    ${infoRow('TR-069 IP', `<span class="mono">${esc(device.ip_address || '-')}</span>`)}
    ${infoRow('Uptime', esc(formatUptime(device.uptime_seconds)))}
    ${infoRow('Last Inform', `<span class="mono">${esc(device.last_inform || '-')}</span>`)}`;

  const connectionBody = `
    ${infoRow('PPPoE Username', esc(device.pppoe_username || '-'))}
    ${infoRow('PPPoE IP', `<span class="mono">${esc(device.pppoe_ip || '-')}</span>`)}
    ${infoRow('TR-069 IP', `<span class="mono">${esc(device.ip_address || '-')}</span>`)}
    ${infoRow('PON Mode', `<strong>${esc(device.pon_mode || device.data_model || '-')}</strong>`)}
    ${infoRow('VLAN Aktif', vlanValue)}
    ${infoRow('Periodic Inform Interval', `${editCell(informPath, pmap[informPath] || '60')} <span class="detail-inline-note">detik</span>`)}
    ${infoRow('Port Forwarding Aktif', esc(mappingSummary))}
    ${infoRow('Web GUI ONT', webIp
      ? `<a class="detail-link" href="http://${esc(webIp)}" target="_blank" rel="noopener">${icon('ext', 'icon-sm')} ${esc(webIp)}</a>`
      : '-')}
    ${infoRow('Connection Request URL', `<span class="mono detail-break">${esc(device.connection_request_url || '-')}</span>`)}`;

  const opticalBody = `
    ${infoRow('PON Status', ponStatus
      ? `<span class="tag ${ponIsUp ? 'tag-on' : 'tag-warn'}">${esc(ponStatus)}</span>`
      : '-')}
    ${infoRow('RX Power', rxValue, qualityTone)}
    ${infoRow('TX Power', `<span class="mono">${esc(formatDbm(optical.tx, true))}</span>`)}
    ${infoRow('Temperature', `<span class="mono">${esc(formatMetric(optical.temperature, '°C', 1))}</span>`)}
    ${infoRow('Bias Current', `<span class="mono">${esc(formatMetric(optical.biasCurrent, 'mA', 2))}</span>`)}
    ${infoRow('Supply Voltage', `<span class="mono">${esc(formatMetric(optical.supplyVoltage, 'V', 3))}</span>`)}
    ${infoRow('FEC / HEC / Drop', `<span class="mono">${esc(optical.fecError ?? '-')} / ${esc(optical.hecError ?? '-')} / ${esc(optical.dropPackets ?? '-')}</span>`)}`;

  const wifiBody = `
    ${infoRow('SSID Aktif', `<div class="detail-tag-row">${activeSsidTags}</div>`)}
    ${infoRow('Client WiFi Terhubung', `<strong>${esc(wifi.activeClientCount)} client</strong>`)}
    ${infoRow('Distribusi Band', bandSummary)}
    ${infoRow('Total SSID Aktif', `${esc(wifi.activeWlans.length)} SSID`)}`;

  const tags = device.tags || [];
  const tagItems = tags.length > 0
    ? tags.map((tag) => `
        <span class="detail-tag">
          ${esc(tag)}
          <a
            href="#"
            class="tag-remove"
            aria-label="Hapus tag ${esc(tag)}"
            data-action="remove-tag"
            data-id="${esc(device.id)}"
            data-tag="${esc(tag)}">×</a>
        </span>`).join('')
    : '<span class="detail-empty-inline">Belum ada tag</span>';

  return `
    <div class="detail-sections">
      ${renderSection('deviceInfo', 'Device Information', 'router', deviceInfoBody)}
      ${renderSection('connection', 'Connection Info', 'globe', connectionBody)}
      ${renderSection('optical', 'Optical Info', 'signal', opticalBody)}
      ${renderSection('wifi', 'WiFi Info', 'wifi', wifiBody)}
    </div>

    <div class="detail-summary-tags">
      <div class="detail-summary-tags-head">
        <span class="detail-summary-tags-label">${icon('tag', 'icon-sm')} Tags</span>
        <span class="detail-summary-tags-hint">${tags.length} tag</span>
      </div>
      <div class="detail-tag-row">
        ${tagItems}
        <input
          id="newTagInp"
          class="detail-tag-input"
          placeholder="Tambah tag..."
          data-keydown="add-tag"
          data-id="${esc(device.id)}">
        <button
          type="button"
          class="detail-tag-add"
          title="Tambah tag"
          aria-label="Tambah tag"
          data-action="add-tag"
          data-id="${esc(device.id)}">
          ${icon('plus', 'icon-sm')}
        </button>
      </div>
    </div>`;
}
