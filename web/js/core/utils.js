import { t } from './i18n.js';

export function esc(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isOnline(timestamp) {
  if (!timestamp) return false;
  const diff = Date.now() - new Date(timestamp).getTime();
  return diff < 10 * 60 * 1000;
}

export function relativeTime(timestamp) {
  if (!timestamp) return t('Belum pernah');
  const time = new Date(timestamp).getTime();
  if (!Number.isFinite(time)) return t('Belum pernah');
  const diff = Math.max(0, Date.now() - time);
  const seconds = Math.floor(diff / 1000);
  if (seconds < 60) return t('{n} detik lalu', { n: seconds });
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return t('{n} menit lalu', { n: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('{n} jam lalu', { n: hours });
  const days = Math.floor(hours / 24);
  return t('{n} hari lalu', { n: days });
}

export function activityInfo(timestamp, intervalSec = null) {
  if (!timestamp) {
    return {
      key: 'offline',
      label: t('Offline'),
      className: 'tag-off',
      detail: t('Belum pernah Inform'),
    };
  }
  const time = new Date(timestamp).getTime();
  if (!Number.isFinite(time)) {
    return {
      key: 'offline',
      label: t('Offline'),
      className: 'tag-off',
      detail: t('Belum pernah Inform'),
    };
  }
  const diff = Date.now() - time;
  const parsedInterval = Number(intervalSec);
  const intervalMs = Number.isFinite(parsedInterval) && parsedInterval > 0
    ? parsedInterval * 1000
    : 60 * 1000;
  const activeLimit = Math.max(2 * 60 * 1000, Math.min(intervalMs * 2, 10 * 60 * 1000));
  const detail = relativeTime(timestamp);
  if (diff <= activeLimit) {
    return { key: 'active', label: t('Aktif'), className: 'tag-on', detail };
  }
  if (diff <= 10 * 60 * 1000) {
    return { key: 'stale', label: t('Stale'), className: 'tag-warn', detail };
  }
  return { key: 'offline', label: t('Offline'), className: 'tag-off', detail };
}

export function activityTag(timestamp, intervalSec = null) {
  const info = activityInfo(timestamp, intervalSec);
  return `<span class="tag ${info.className}">${esc(info.label)}</span>`;
}

export function taskStatusClass(status) {
  switch (String(status || '').toLowerCase()) {
    case 'done': return 'tag-on';
    case 'failed': return 'tag-off';
    case 'running': return 'tag-info';
    case 'waiting_transfer': return 'tag-warn';
    case 'cancelled': return 'tag-off';
    default: return 'tag-warn';
  }
}

export function taskStatusLabel(status) {
  switch (String(status || '').toLowerCase()) {
    case 'pending': return t('Pending');
    case 'running': return t('Berjalan');
    case 'waiting_transfer': return t('Menunggu TransferComplete');
    case 'done': return t('Selesai');
    case 'failed': return t('Gagal');
    case 'cancelled': return t('Dibatalkan');
    default: return status || '-';
  }
}

export function formatUptime(seconds) {
  if (!seconds || seconds <= 0) return '-';
  const days = Math.floor(seconds / 86400);
  const hours = Math.floor((seconds % 86400) / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  return days > 0
    ? t('{days}h {hours}j', { days, hours })
    : t('{hours}j {minutes}m', { hours, minutes });
}

export function rxMeter(rx, thresholds = null) {
  if (rx == null) return `<span class="tag tag-warn">${t('N/A')}</span>`;

  const alarm = thresholds?.alarm ?? -27;
  const good = thresholds?.good ?? -24;
  const percent = Math.max(6, Math.min(100, Math.round(((rx + 33) / 21) * 100)));
  const level = rx <= alarm ? 'critical' : rx <= good ? 'warning' : 'good';

  return `
    <div class="rx-meter ${level}">
      <div class="rx-top">${Number(rx).toFixed(2)} dBm</div>
      <div class="rx-track">
        <div class="rx-fill" style="width:${percent}%"></div>
      </div>
    </div>`;
}

export function onlineTag(timestamp) {
  return isOnline(timestamp)
    ? `<span class="tag tag-on">${t('Online')}</span>`
    : `<span class="tag tag-off">${t('Offline')}</span>`;
}

export function debounce(fn, delay = 250) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), delay);
  };
}
