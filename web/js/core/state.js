function readLocalStorage(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (_) {
    return fallback;
  }
}

const savedDevLimit = parseInt(readLocalStorage('dev_limit', '25'), 10);
const devLimit = [25, 50, 100].includes(savedDevLimit) ? savedDevLimit : 25;

export const AUTO_POLL_OPTIONS = [
  { ms: 0, label: 'Manual' },
  { ms: 5000, label: '5 dtk' },
  { ms: 10000, label: '10 dtk' },
  { ms: 15000, label: '15 dtk' },
  { ms: 30000, label: '30 dtk' },
  { ms: 60000, label: '1 mnt' },
  { ms: 300000, label: '5 mnt' },
];

const pollValues = AUTO_POLL_OPTIONS.map((option) => option.ms);
const savedPollMs = parseInt(readLocalStorage('rust_acs_auto_poll_ms', '15000'), 10);
const autoPollMs = pollValues.includes(savedPollMs) && savedPollMs > 0 ? savedPollMs : 15000;
const autoPollOn = readLocalStorage('rust_acs_auto_poll_on', 'true') !== 'false';

export const state = {
  page: 'dashboard',
  deviceId: null,
  tab: 'summary',
  acsTab: 'vparams',
  autoPollOn,
  autoPollMs,
  acsSearch: '',
  devSort: readLocalStorage('dev_sort', 'pppoe_asc'),
  devPage: 1,
  devLimit,
  selectedDeviceIds: new Set(),
  devViewMode: readLocalStorage('rust_acs_dev_view', 'matrix'),
  devFilter: 'all',
  devSearch: '',
  faultPage: 1,
  faultLimit: 25,
  acsTaskPage: 1,
  acsTaskLimit: 25,
  acsPresets: [],
  acsProvisions: [],
  acsVparams: [],
  detectedUserPaths: [],
  detailSections: {
    deviceInfo: true,
    connection: true,
    optical: true,
    wifi: true,
  },
};

export const pageTitles = {
  dashboard: 'Dashboard',
  devices: 'Perangkat ONT',
  detail: 'Detail Perangkat ONT',
  acs: 'GenieACS Engine',
  faults: 'Faults',
  settings: 'Pengaturan',
  import: 'Impor GenieACS',
  profiles: 'Profil Vendor',
};
