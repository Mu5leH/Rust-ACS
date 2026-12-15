import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { renderPagination } from '../core/pagination.js';
import { state } from '../core/state.js';
import { esc, onlineTag, rxMeter } from '../core/utils.js';

const FILTERS = [
  ['all', 'Semua'],
  ['online', 'Online'],
  ['offline', 'Offline'],
  ['crit', 'Redaman kritis'],
  ['zte', 'ZTE'],
  ['ciot', 'CIOT'],
  ['huawei', 'Huawei'],
  ['zicg', 'ZICG'],
  ['nokia', 'Nokia'],
  ['fiberhome', 'FiberHome'],
];

const SORTS = [
  ['pppoe_asc', 'PPPoE A-Z'],
  ['serial_asc', 'Serial A-Z'],
  ['online_first', 'Online dulu'],
  ['rx_worst', 'Redaman terburuk'],
  ['inform_desc', 'Inform terbaru'],
];

function buildQuery() {
  const params = new URLSearchParams();
  params.set('page', String(state.devPage));
  params.set('limit', String(state.devLimit));
  if (state.devSearch.trim()) params.set('q', state.devSearch.trim());
  if (['online', 'offline', 'crit'].includes(state.devFilter)) {
    params.set('status', state.devFilter);
  } else if (state.devFilter !== 'all') {
    params.set('vendor', state.devFilter);
  }
  params.set('sort', state.devSort);
  return params.toString();
}

function tagsHtml(device) {
  const tags = device.tags || [];
  if (!tags.length) return '';
  return `<div class="device-cell-tags">${tags.map((tag) => `<span class="tag tag-info">${esc(tag)}</span>`).join('')}</div>`;
}

function renderCards(devices, thresholds) {
  return `
    <div class="device-grid">
      ${devices.map((device) => `
        <article class="device-card">
          <button type="button" class="device-card-main" data-action="open-device" data-id="${esc(device.id)}">
            <div class="device-card-top">
              <div class="device-card-id">
                <span class="device-card-model">${esc(device.model_name || device.product_class)}</span>
                <span class="device-card-serial">${esc(device.manufacturer)} · ${esc(device.serial_number)}</span>
              </div>
              ${onlineTag(device.last_inform)}
            </div>

            <div class="device-card-signal">
              ${rxMeter(device.rx_power, thresholds)}
              <div class="device-card-facts">
                <span>${icon('therm', 'icon-sm')} ${device.temperature != null ? esc(device.temperature) + '°C' : '-'}</span>
                <span>${icon('users', 'icon-sm')} ${esc(device.active_devices)} client</span>
              </div>
            </div>

            <div class="device-card-details">
              <div class="device-detail-row">
                <span>PPPoE</span>
                <strong>${esc(device.pppoe_username || '-')}</strong>
              </div>
              <div class="device-detail-row">
                <span>SSID</span>
                <strong>${esc(device.wlan_ssid || '-')}</strong>
              </div>
              <div class="device-detail-row">
                <span>IP Address</span>
                <strong class="mono">${esc(device.pppoe_ip || device.ip_address || '-')}</strong>
              </div>
              <div class="device-detail-row">
                <span>Profil</span>
                <strong class="profile-badge">${esc(device.vendor_profile || '-')}</strong>
              </div>
              ${(device.tags || []).length ? `
                <div class="device-detail-row">
                  <span>Tags</span>
                  <strong class="device-card-tags">${(device.tags || []).map((tag) => `<span class="tag tag-info">${esc(tag)}</span>`).join('')}</strong>
                </div>` : ''}
            </div>
          </button>
          <div class="device-card-actions">
            <button
              type="button"
              class="btn btn-ghost btn-sm"
              data-action="add-device-tag"
              data-id="${esc(device.id)}"
              data-label="${esc(device.pppoe_username || device.serial_number || device.id)}">
              ${icon('tag', 'icon-sm')} Tambah tag
            </button>
          </div>
        </article>`).join('')}
    </div>`;
}

function renderTable(devices, thresholds) {
  const allSelected = devices.length > 0 && devices.every((device) => state.selectedDeviceIds.has(device.id));

  return `
    <div class="table-wrap device-table-wrap">
      <table class="device-table">
        <thead>
          <tr>
            <th class="w-36">
              <input
                type="checkbox"
                id="chkAllDev"
                aria-label="Pilih semua perangkat di halaman ini"
                data-change="toggle-all-devices"
                ${allSelected ? 'checked' : ''}>
            </th>
            <th>Perangkat</th>
            <th>Status</th>
            <th>PPPoE</th>
            <th>Optical RX</th>
            <th>WiFi</th>
            <th>Suhu</th>
            <th>Aksi</th>
          </tr>
        </thead>
        <tbody>
          ${devices.map((device) => `
            <tr>
              <td data-label="" class="cell-check">
                <input
                  type="checkbox"
                  class="chk-dev"
                  value="${esc(device.id)}"
                  aria-label="Pilih ${esc(device.serial_number)}"
                  data-change="toggle-device"
                  data-id="${esc(device.id)}"
                  ${state.selectedDeviceIds.has(device.id) ? 'checked' : ''}>
              </td>
              <td data-label="Perangkat">
                <div class="device-cell">
                  <strong>${esc(device.model_name || device.product_class || '-')}</strong>
                  <span class="device-cell-sub mono">${esc(device.manufacturer || '-')} · ${esc(device.serial_number || '-')}</span>
                  <div class="device-cell-badges">
                    <span class="profile-badge">${esc(device.vendor_profile || '-')}</span>
                    ${tagsHtml(device)}
                  </div>
                </div>
              </td>
              <td data-label="Status">${onlineTag(device.last_inform)}</td>
              <td data-label="PPPoE">
                <div class="device-cell">
                  <strong>${esc(device.pppoe_username || '-')}</strong>
                  <span class="device-cell-sub mono">${esc(device.pppoe_ip || device.ip_address || '-')}${device.vlan_id ? ` · VLAN ${esc(device.vlan_id)}` : ''}</span>
                </div>
              </td>
              <td data-label="Optical RX">${rxMeter(device.rx_power, thresholds)}</td>
              <td data-label="WiFi">
                <div class="device-cell">
                  <strong>${esc(device.wlan_ssid || '-')}</strong>
                  <span class="device-cell-sub">${esc(device.active_devices)} client</span>
                </div>
              </td>
              <td data-label="Suhu" class="mono">${device.temperature != null ? esc(device.temperature) + ' °C' : '-'}</td>
              <td data-label="Aksi" class="cell-actions">
                <div class="row row-actions">
                  <button type="button" class="btn btn-ghost btn-sm" title="Detail" data-action="open-device" data-id="${esc(device.id)}">
                    ${icon('eye', 'icon-sm')}
                  </button>
                  <button type="button" class="btn btn-ghost btn-sm" title="Summon" data-action="summon-device" data-id="${esc(device.id)}">
                    ${icon('zap', 'icon-sm')}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm"
                    title="Tambah tag"
                    data-action="add-device-tag"
                    data-id="${esc(device.id)}"
                    data-label="${esc(device.pppoe_username || device.serial_number || device.id)}">
                    ${icon('tag', 'icon-sm')}
                  </button>
                  <button
                    type="button"
                    class="btn btn-ghost btn-sm btn-danger-ghost"
                    title="Hapus"
                    data-action="delete-device"
                    data-id="${esc(device.id)}"
                    data-label="${esc(device.pppoe_username || device.serial_number || '')}">
                    ${icon('trash', 'icon-sm')}
                  </button>
                </div>
              </td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}

export async function renderDevices(view) {
  const response = await api('/api/devices?' + buildQuery());
  const devices = response.items || [];
  const total = response.total || 0;
  const counts = response.counts || {};
  const thresholds = response.thresholds || null;
  state.devPage = response.page || 1;

  const previousWindowY = window.scrollY;
  const previousTableWrap = view.querySelector('.table-wrap');
  const previousLeft = previousTableWrap ? previousTableWrap.scrollLeft : 0;
  const previousTop = previousTableWrap ? previousTableWrap.scrollTop : 0;

  const pagination = renderPagination({
    page: state.devPage,
    totalPages: response.total_pages || 0,
    total,
    limit: state.devLimit,
    action: 'set-device-page',
    limitChange: 'set-device-limit',
  });

  view.innerHTML = `
    <div class="page devices-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Perangkat ONT</h1>
          <p>Kelola perangkat terdaftar, saring berdasarkan status atau vendor, lalu buka detail untuk tindakan lanjutan.</p>
        </div>
        <div class="page-header-actions">
          <span class="page-count">${total} perangkat</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="reload-page">
            ${icon('refresh', 'icon-sm')} Muat ulang
          </button>
        </div>
      </header>

      <section class="panel devices-controls">
        <div class="devices-toolbar">
          <input
            id="devSearchInput"
            class="input-search"
            type="search"
            placeholder="Cari SN, model, PPPoE, SSID, IP..."
            aria-label="Cari perangkat"
            value="${esc(state.devSearch)}"
            data-input="search-devices">

          <div class="devices-toolbar-actions">
            <label class="sort-control">
              <span>Urutkan</span>
              <select class="input-compact" aria-label="Urutkan perangkat" data-change="sort-devices">
                ${SORTS.map(([value, label]) => `
                  <option value="${value}" ${state.devSort === value ? 'selected' : ''}>${label}</option>`).join('')}
              </select>
            </label>

            <div class="segmented" role="group" aria-label="Mode tampilan">
              <button
                type="button"
                class="segmented-btn ${state.devViewMode === 'matrix' ? 'active' : ''}"
                data-action="set-device-view"
                data-mode="matrix"
                aria-pressed="${state.devViewMode === 'matrix'}">
                ${icon('list', 'icon-sm')} Tabel
              </button>
              <button
                type="button"
                class="segmented-btn ${state.devViewMode === 'cards' ? 'active' : ''}"
                data-action="set-device-view"
                data-mode="cards"
                aria-pressed="${state.devViewMode === 'cards'}">
                ${icon('grid', 'icon-sm')} Kartu
              </button>
            </div>

            <button
              type="button"
              id="bulkDelDevBtn"
              class="btn btn-danger btn-sm"
              data-action="bulk-delete-devices"
              ${state.selectedDeviceIds.size > 0 ? '' : 'hidden'}>
              ${icon('trash', 'icon-sm')}
              Hapus terpilih (<span id="bulkDelDevCnt">${state.selectedDeviceIds.size}</span>)
            </button>
          </div>
        </div>

        <div class="filter-tabs" aria-label="Filter perangkat">
          ${FILTERS.map(([key, label]) => `
            <button
              type="button"
              class="filter-tab ${state.devFilter === key ? 'active' : ''}"
              data-action="filter-devices"
              data-filter="${key}">
              ${label}
              <span class="filter-count">${counts[key] ?? 0}</span>
            </button>`).join('')}
        </div>
      </section>

      ${total === 0
        ? '<section class="panel"><p class="empty-state">Tidak ada perangkat yang cocok dengan filter.</p></section>'
        : `<section class="panel panel-flush">
            ${state.devViewMode === 'cards'
              ? `<div class="panel-body">${renderCards(devices, thresholds)}</div>`
              : renderTable(devices, thresholds)}
            ${pagination}
          </section>`}
    </div>`;

  const newTableWrap = view.querySelector('.table-wrap');
  if (newTableWrap) {
    newTableWrap.scrollLeft = previousLeft;
    newTableWrap.scrollTop = previousTop;
  }
  if (previousWindowY > 0) window.scrollTo(0, previousWindowY);
}
