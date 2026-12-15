function readLocalStorage(key, fallback) {
  try {
    return localStorage.getItem(key) || fallback;
  } catch (_) {
    return fallback;
  }
}

const savedDevLimit = parseInt(readLocalStorage('dev_limit', '25'), 10);
const devLimit = [25, 50, 100].includes(savedDevLimit) ? savedDevLimit : 25;

export const state = {
  page: 'dashboard',
  deviceId: null,
  tab: 'summary',
  acsTab: 'vparams',
  autoPollOn: true,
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
