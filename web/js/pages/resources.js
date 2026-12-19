import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { formatDateTime, t } from '../core/i18n.js';
import { esc, formatUptime } from '../core/utils.js';

function formatBytes(bytes, decimals = 1) {
  const value = Math.max(0, Number(bytes) || 0);
  if (value < 1024) return `${Math.round(value)} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let current = value;
  let index = -1;
  do {
    current /= 1024;
    index += 1;
  } while (current >= 1024 && index < units.length - 1);
  const digits = current >= 100 ? 0 : decimals;
  return `${current.toFixed(digits)} ${units[index]}`;
}

function formatRate(bytesPerSec) {
  return `${formatBytes(bytesPerSec)}/s`;
}

function formatPercent(value) {
  return `${(Number(value) || 0).toFixed(1)}%`;
}

function formatNumber(value, decimals = 0) {
  const num = Number(value) || 0;
  return num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

function usageBar(percent, { warn = 80, danger = 92 } = {}) {
  const value = Math.max(0, Math.min(100, Number(percent) || 0));
  const tone = value >= danger ? 'tone-danger' : value >= warn ? 'tone-warn' : '';
  return `
    <div class="bar-track res-bar ${tone}" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${value.toFixed(1)}">
      <div class="bar-fill" style="width:${value.toFixed(1)}%"></div>
    </div>`;
}

function renderChart(series, { fixedMax = null } = {}) {
  const width = 640;
  const height = 176;
  const padX = 8;
  const padY = 14;
  const values = series.flatMap((s) => (s.values || []).map(Number).filter(Number.isFinite));
  let max = fixedMax;
  if (max == null) {
    const peak = values.length ? Math.max(...values) : 0;
    max = peak > 0 ? peak * 1.2 : 1;
  }
  const count = Math.max(1, ...series.map((s) => (s.values || []).length));
  const plotW = width - padX * 2;
  const plotH = height - padY * 2;
  const xAt = (i) => (count <= 1 ? padX + plotW / 2 : padX + (i / (count - 1)) * plotW);
  const yAt = (value) => {
    const clamped = Math.max(0, Math.min(Number(value) || 0, max));
    return height - padY - (clamped / max) * plotH;
  };

  const grid = [0, 0.5, 1]
    .map((fraction) => {
      const y = padY + fraction * plotH;
      return `<line class="res-chart-grid" x1="${padX}" y1="${y.toFixed(1)}" x2="${width - padX}" y2="${y.toFixed(1)}"/>`;
    })
    .join('');

  const shapes = series
    .map((s) => {
      const vals = s.values || [];
      if (!vals.length) return '';
      const points = vals
        .map((value, i) => `${xAt(i).toFixed(1)},${yAt(value).toFixed(1)}`)
        .join(' ');
      const baseline = (height - padY).toFixed(1);
      const area = `${xAt(0).toFixed(1)},${baseline} ${points} ${xAt(vals.length - 1).toFixed(1)},${baseline}`;
      return `<polygon class="res-chart-area ${s.className || ''}" points="${area}"/><polyline class="res-chart-line ${s.className || ''}" points="${points}"/>`;
    })
    .join('');

  const label = series.map((s) => `${s.label} ${s.current || ''}`).join(', ');
  return `
    <svg class="res-chart" viewBox="0 0 ${width} ${height}" role="img" aria-label="${esc(label)}">
      ${grid}
      ${shapes}
    </svg>`;
}

function renderLegend(items) {
  return `
    <div class="res-legend">
      ${items
        .map(
          (item) => `
            <span class="res-legend-item">
              <span class="res-legend-dot ${item.className || ''}"></span>
              <span>${esc(item.label)}</span>
              <b>${esc(item.value)}</b>
            </span>`,
        )
        .join('')}
    </div>`;
}

function renderKv(items) {
  return `
    <div class="res-kv-grid">
      ${items
        .map(
          (item) => `
            <div class="res-kv">
              <span>${esc(item.label)}</span>
              <strong title="${esc(item.title || item.value)}">${esc(item.value)}</strong>
            </div>`,
        )
        .join('')}
    </div>`;
}

function renderInterfaces(interfaces) {
  if (!interfaces || interfaces.length === 0) {
    return `<p class="empty-inline">${t('Tidak ada interface jaringan terdeteksi.')}</p>`;
  }
  return `
    <div class="table-wrap res-interface-table">
      <table>
        <thead>
          <tr>
            <th>${t('Interface')}</th>
            <th>${t('RX sekarang')}</th>
            <th>${t('TX sekarang')}</th>
            <th>${t('Total RX')}</th>
            <th>${t('Total TX')}</th>
          </tr>
        </thead>
        <tbody>
          ${interfaces
            .map(
              (iface) => `
                <tr>
                  <td class="mono">${esc(iface.name)}</td>
                  <td class="mono">${esc(formatRate(iface.rx_bytes_per_sec))}</td>
                  <td class="mono">${esc(formatRate(iface.tx_bytes_per_sec))}</td>
                  <td class="mono">${esc(formatBytes(iface.rx_bytes))}</td>
                  <td class="mono">${esc(formatBytes(iface.tx_bytes))}</td>
                </tr>`,
            )
            .join('')}
        </tbody>
      </table>
    </div>`;
}

export async function renderResources(view, context = {}) {
  const data = await api('/api/resources');
  if (context.isCurrent && !context.isCurrent()) return;
  const current = data.current || {};
  const server = current.server || {};
  const app = current.app || {};
  const disk = current.disk || {};
  const database = current.database || {};
  const network = current.network || {};
  const history = Array.isArray(data.history) ? data.history : [current];
  const intervalSecs = Math.max(1, Math.round((Number(data.sample_interval_ms) || 2000) / 1000));

  const cpuSeries = [
    {
      label: t('CPU server'),
      className: 'series-accent',
      values: history.map((item) => item?.server?.cpu_percent ?? 0),
      current: formatPercent(server.cpu_percent),
    },
    {
      label: t('CPU aplikasi'),
      className: 'series-info',
      values: history.map((item) => item?.app?.cpu_percent ?? 0),
      current: formatPercent(app.cpu_percent),
    },
  ];
  const memorySeries = [
    {
      label: t('Memori server'),
      className: 'series-accent',
      values: history.map((item) => item?.server?.memory_percent ?? 0),
      current: formatPercent(server.memory_percent),
    },
  ];
  const networkSeries = [
    {
      label: t('RX'),
      className: 'series-info',
      values: history.map((item) => item?.network?.rx_bytes_per_sec ?? 0),
      current: formatRate(network.rx_bytes_per_sec),
    },
    {
      label: t('TX'),
      className: 'series-warn',
      values: history.map((item) => item?.network?.tx_bytes_per_sec ?? 0),
      current: formatRate(network.tx_bytes_per_sec),
    },
  ];

  const loadAvg = Array.isArray(server.load_average) ? server.load_average : [0, 0, 0];

  view.innerHTML = `
    <div class="page resources-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>${t('Penggunaan resource')}</h1>
          <p>${t('Pantau pemakaian CPU, memori, disk, jaringan, dan proses Rust-ACS pada server secara real-time.')}</p>
        </div>
        <div class="page-header-actions">
          <span class="page-count">${t('{count} sampel · tiap {seconds} dtk', { count: history.length, seconds: intervalSecs })}</span>
          <button type="button" class="btn btn-ghost btn-sm" data-action="reload-page">
            ${icon('refresh', 'icon-sm')} ${t('Muat ulang')}
          </button>
        </div>
      </header>

      <section class="overview-strip" aria-label="${t('Ringkasan penggunaan resource')}">
        <div class="overview-cell">
          <span class="overview-label">${t('CPU server')}</span>
          <strong class="overview-value ${Number(server.cpu_percent) >= 85 ? 'text-danger' : ''}">${esc(formatPercent(server.cpu_percent))}</strong>
          <span class="overview-note">${t('{cores} core · load {load}', { cores: esc(server.cpu_cores ?? '-'), load: esc(Number(loadAvg[0] || 0).toFixed(2)) })}</span>
        </div>
        <div class="overview-cell">
          <span class="overview-label">${t('Memori server')}</span>
          <strong class="overview-value ${Number(server.memory_percent) >= 90 ? 'text-danger' : ''}">${esc(formatPercent(server.memory_percent))}</strong>
          <span class="overview-note">${esc(formatBytes(server.memory_used_bytes))} / ${esc(formatBytes(server.memory_total_bytes))}</span>
        </div>
        <div class="overview-cell">
          <span class="overview-label">${t('CPU aplikasi')}</span>
          <strong class="overview-value text-accent">${esc(formatPercent(app.cpu_percent))}</strong>
          <span class="overview-note">${t('≈ {cores} core dari {total} core · CPU time {time}', {
            cores: (Number(app.cpu_per_core_percent || 0) / 100).toFixed(2),
            total: esc(server.cpu_cores ?? '-'),
            time: t('{value} dtk', { value: Number(app.cpu_time_seconds || 0).toFixed(1) }),
          })}</span>
        </div>
        <div class="overview-cell">
          <span class="overview-label">${t('Memori aplikasi')}</span>
          <strong class="overview-value text-accent">${esc(formatBytes(app.memory_rss_bytes))}</strong>
          <span class="overview-note">${t('{percent} total · {threads} thread', { percent: esc(formatPercent(app.memory_percent)), threads: esc(app.threads ?? 0) })}</span>
        </div>
      </section>

      <section class="panel">
        <div class="panel-head">
          <div>
            <h2>${t('CPU server & aplikasi')}</h2>
            <p>${t('Perbandingan pemakaian CPU seluruh server dengan proses Rust-ACS pada skala yang sama (porsi total kapasitas CPU server).')}</p>
          </div>
          <span class="panel-unit">%</span>
        </div>
        <div class="panel-body res-panel-body">
          ${renderLegend([
            { label: t('CPU server'), value: formatPercent(server.cpu_percent), className: 'series-accent' },
            { label: t('CPU aplikasi'), value: formatPercent(app.cpu_percent), className: 'series-info' },
            { label: t('Load average'), value: loadAvg.map((v) => Number(v || 0).toFixed(2)).join(' / '), className: 'series-load' },
          ])}
          ${renderChart(cpuSeries, { fixedMax: Math.max(100, ...cpuSeries.flatMap((s) => s.values)) })}
          <div class="res-meta">
            <span><b>${t('Host')}:</b> ${esc(server.hostname || '-')}</span>
            <span><b>${t('OS')}:</b> ${esc(server.os || '-')}</span>
            <span><b>${t('Kernel')}:</b> ${esc(server.kernel || '-')}</span>
            <span><b>${t('Uptime server')}:</b> ${esc(formatUptime(server.uptime_seconds))}</span>
          </div>
        </div>
      </section>

      <div class="dashboard-layout">
        <section class="panel dashboard-span-6">
          <div class="panel-head">
            <div>
              <h2>${t('Memori server')}</h2>
              <p>${t('Pemakaian RAM dan swap server berdasarkan data /proc/meminfo.')}</p>
            </div>
            <span class="panel-unit">%</span>
          </div>
          <div class="panel-body res-panel-body">
            <div class="res-usage-row">
              <div class="res-usage-head">
                <span>${t('RAM terpakai')}</span>
                <strong>${esc(formatBytes(server.memory_used_bytes))} / ${esc(formatBytes(server.memory_total_bytes))} · ${esc(formatPercent(server.memory_percent))}</strong>
              </div>
              ${usageBar(server.memory_percent, { warn: 80, danger: 92 })}
              <small class="muted">${t('Tersedia {value}', { value: formatBytes(server.memory_available_bytes) })}</small>
            </div>
            <div class="res-usage-row">
              <div class="res-usage-head">
                <span>${t('Swap terpakai')}</span>
                <strong>${esc(formatBytes(server.swap_used_bytes))} / ${esc(formatBytes(server.swap_total_bytes))} · ${esc(formatPercent(server.swap_percent))}</strong>
              </div>
              ${usageBar(server.swap_percent, { warn: 50, danger: 80 })}
            </div>
            ${renderChart(memorySeries, { fixedMax: 100 })}
          </div>
        </section>

        <section class="panel dashboard-span-6">
          <div class="panel-head">
            <div>
              <h2>${t('Proses aplikasi Rust-ACS')}</h2>
              <p>${t('Penggunaan resource oleh proses aplikasi yang sedang berjalan.')}</p>
            </div>
            <span class="tag tag-info mono">PID ${esc(app.pid ?? '-')}</span>
          </div>
          <div class="panel-body res-panel-body">
            ${renderKv([
              { label: t('Nama proses'), value: app.name || 'rust-acs' },
              { label: t('CPU porsi server'), value: formatPercent(app.cpu_percent) },
              { label: t('CPU per core'), value: `${formatPercent(app.cpu_per_core_percent)} (${(Number(app.cpu_per_core_percent || 0) / 100).toFixed(2)} core)` },
              { label: t('CPU time'), value: t('{value} dtk', { value: Number(app.cpu_time_seconds || 0).toFixed(2) }) },
              { label: t('RAM (RSS)'), value: formatBytes(app.memory_rss_bytes) },
              { label: t('Memori virtual'), value: formatBytes(app.memory_virtual_bytes) },
              { label: t('Thread'), value: formatNumber(app.threads) },
              { label: t('File descriptor terbuka'), value: formatNumber(app.open_fds) },
              { label: t('Baca I/O proses'), value: formatBytes(app.io_read_bytes) },
              { label: t('Tulis I/O proses'), value: formatBytes(app.io_write_bytes) },
              { label: t('Database SQLite'), value: formatBytes(database.total_size_bytes), title: database.path || '-' },
            ])}
          </div>
        </section>

        <section class="panel dashboard-span-6">
          <div class="panel-head">
            <div>
              <h2>${t('Disk & database')}</h2>
              <p>${t('Kapasitas penyimpanan filesystem database dan ukuran file SQLite.')}</p>
            </div>
            <span class="panel-unit">${esc(database.path ? t('DB') : '')}</span>
          </div>
          <div class="panel-body res-panel-body">
            <div class="res-usage-row">
              <div class="res-usage-head">
                <span>${t('Filesystem')} <code class="mono">${esc(disk.path || '-')}</code></span>
                <strong>${esc(formatBytes(disk.used_bytes))} / ${esc(formatBytes(disk.total_bytes))} · ${esc(formatPercent(disk.percent))}</strong>
              </div>
              ${usageBar(disk.percent, { warn: 80, danger: 90 })}
              <small class="muted">${t('Bebas {value}', { value: formatBytes(disk.free_bytes) })}</small>
            </div>
            ${renderKv([
              { label: t('File database'), value: formatBytes(database.size_bytes), title: database.path || '-' },
              { label: t('File WAL'), value: formatBytes(database.wal_size_bytes) },
              { label: t('Total database'), value: formatBytes(database.total_size_bytes), title: database.path || '-' },
              { label: t('Total disk'), value: formatBytes(disk.total_bytes) },
            ])}
            <p class="res-path mono" title="${esc(database.path || '')}">${esc(database.path || '-')}</p>
          </div>
        </section>

        <section class="panel dashboard-span-6">
          <div class="panel-head">
            <div>
              <h2>${t('Jaringan server')}</h2>
              <p>${t('Throughput antarmuka jaringan non-loopback server.')}</p>
            </div>
            <span class="panel-unit">B/s</span>
          </div>
          <div class="panel-body res-panel-body">
            ${renderLegend([
              { label: t('RX'), value: formatRate(network.rx_bytes_per_sec), className: 'series-info' },
              { label: t('TX'), value: formatRate(network.tx_bytes_per_sec), className: 'series-warn' },
              { label: t('Total RX'), value: formatBytes(network.rx_bytes), className: 'series-muted' },
              { label: t('Total TX'), value: formatBytes(network.tx_bytes), className: 'series-muted' },
            ])}
            ${renderChart(networkSeries)}
            ${renderInterfaces(network.interfaces)}
          </div>
        </section>
      </div>

      <p class="res-footnote muted">
        ${t('Diperbarui {time} · sampel disimpan di memori setiap {seconds} detik.', {
          time: formatDateTime(current.timestamp),
          seconds: intervalSecs,
        })}
      </p>
    </div>`;
}
