export const DEFAULT_TIMEZONE = 'Asia/Jakarta';
const TIMEZONE_STORAGE_KEY = 'rust_acs_timezone';

const INDONESIA_TIMEZONES = [
  ['Asia/Jakarta', 'WIB'],
  ['Asia/Makassar', 'WITA'],
  ['Asia/Jayapura', 'WIT'],
];

const FALLBACK_TIMEZONES = [
  'UTC',
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Bangkok',
  'Asia/Tokyo',
  'Asia/Shanghai',
  'Asia/Kolkata',
  'Asia/Dubai',
  'Europe/London',
  'Europe/Amsterdam',
  'America/New_York',
  'America/Los_Angeles',
  'Australia/Sydney',
];

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isValidTimezone(value) {
  if (!value || typeof value !== 'string') return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: value }).format(new Date());
    return true;
  } catch (_) {
    return false;
  }
}

function readSavedTimezone() {
  try {
    const saved = localStorage.getItem(TIMEZONE_STORAGE_KEY);
    if (isValidTimezone(saved)) return saved;
  } catch (_) {}
  return null;
}

let currentTimezone = readSavedTimezone() || DEFAULT_TIMEZONE;

export function getTimezone() {
  return currentTimezone;
}

export function setTimezone(value, { persist = true } = {}) {
  const next = isValidTimezone(value) ? value : DEFAULT_TIMEZONE;
  currentTimezone = next;
  if (persist) {
    try {
      localStorage.setItem(TIMEZONE_STORAGE_KEY, next);
    } catch (_) {}
  }
  return next;
}

export function timezoneOffsetLabel(timeZone) {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      timeZoneName: 'shortOffset',
    }).formatToParts(new Date());
    return parts.find((part) => part.type === 'timeZoneName')?.value || '';
  } catch (_) {
    return '';
  }
}

export function timezoneLabel(timeZone, shortName = '') {
  const tz = String(timeZone || DEFAULT_TIMEZONE);
  const offset = timezoneOffsetLabel(tz);
  const base = offset ? `${tz} (${offset})` : tz;
  return shortName ? `${base} · ${shortName}` : base;
}

export function timezoneOptionsHtml(selected, labels = {}) {
  const current = isValidTimezone(selected) ? selected : DEFAULT_TIMEZONE;
  let supported = [];
  try {
    if (typeof Intl.supportedValuesOf === 'function') {
      supported = Intl.supportedValuesOf('timeZone');
    }
  } catch (_) {}
  if (!Array.isArray(supported) || supported.length === 0) {
    supported = FALLBACK_TIMEZONES;
  }

  const indonesiaValues = new Set(INDONESIA_TIMEZONES.map(([zone]) => zone));
  const all = new Set(supported);
  all.add('UTC');
  all.add(current);
  INDONESIA_TIMEZONES.forEach(([zone]) => all.add(zone));

  const option = (zone, extra = '') => {
    const label = timezoneLabel(zone, extra);
    return `<option value="${escapeHtml(zone)}"${zone === current ? ' selected' : ''}>${escapeHtml(label)}</option>`;
  };

  const indonesia = INDONESIA_TIMEZONES
    .map(([zone, shortName]) => option(zone, shortName))
    .join('');
  const others = [...all]
    .filter((zone) => !indonesiaValues.has(zone) && zone !== 'UTC')
    .sort((a, b) => a.localeCompare(b))
    .map((zone) => option(zone))
    .join('');

  const indonesiaLabel = labels.indonesia || 'Indonesia';
  const utcLabel = labels.utc || 'UTC';
  const othersLabel = labels.others || 'Zona waktu lainnya';

  return `
    <optgroup label="${escapeHtml(indonesiaLabel)}">${indonesia}</optgroup>
    <optgroup label="${escapeHtml(utcLabel)}">${option('UTC')}</optgroup>
    <optgroup label="${escapeHtml(othersLabel)}">${others}</optgroup>`;
}

export function parseDateValue(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const raw = String(value ?? '').trim();
  if (!raw) return null;

  // SQLite datetime('now') stores UTC as "YYYY-MM-DD HH:MM:SS" without a zone.
  const sqliteMatch = /^(\d{4}-\d{2}-\d{2})[ T](\d{2}:\d{2}:\d{2}(?:\.\d+)?)(.*)$/.exec(raw);
  let normalized = raw;
  if (sqliteMatch) {
    const [, datePart, timePart, rest] = sqliteMatch;
    const suffix = rest.trim();
    const zoneSuffix = suffix && /^(z|[+-]\d{2}:?\d{2})$/i.test(suffix) ? suffix : 'Z';
    normalized = `${datePart}T${timePart}${zoneSuffix}`;
  }

  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatDateTimeInZone(value, timeZone, locale = 'id-ID', { withZone = false } = {}) {
  if (value === null || value === undefined || value === '') return '-';
  const date = parseDateValue(value);
  if (!date) return String(value);

  const tz = isValidTimezone(timeZone) ? timeZone : DEFAULT_TIMEZONE;
  const options = {
    timeZone: tz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  };
  if (withZone) options.timeZoneName = 'short';

  try {
    return new Intl.DateTimeFormat(locale, options).format(date);
  } catch (_) {
    return date.toLocaleString(locale);
  }
}
