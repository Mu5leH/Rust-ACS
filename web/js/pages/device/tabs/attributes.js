import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { t } from '../../../core/i18n.js';

function notificationLabel(value) {
  switch (Number(value)) {
    case 0: return t('Tidak ada notifikasi');
    case 1: return t('Passive');
    case 2: return t('Active');
    case 3: return t('Passive + Active');
    default: return String(value ?? 0);
  }
}

export function renderAttributesTab({
  device,
  parameterAttributes = {},
  rpcMethods = [],
}) {
  const entries = Object.entries(parameterAttributes || {});
  const rows = entries.map(([name, attr]) => `
    <tr>
      <td class="mono detail-break">${esc(name)}</td>
      <td>${esc(notificationLabel(attr?.notification))}</td>
      <td>${attr?.notification_change ? t('Ya') : t('Tidak')}</td>
      <td class="mono">${Array.isArray(attr?.access_list) && attr.access_list.length ? esc(attr.access_list.join(', ')) : '-'}</td>
    </tr>`).join('');

  const rpcTags = rpcMethods.length
    ? rpcMethods.map((method) => `<span class="tag tag-info">${esc(method)}</span>`).join('')
    : `<span class="detail-empty-inline">${t('Belum ada data GetRPCMethods.')}</span>`;

  return `
    <div class="subpanel">
      <h4>${t('RPC Methods didukung CPE')}</h4>
      <div class="tag-row">${rpcTags}</div>
    </div>

    <div class="subpanel mt-12">
      <h4>${t('Atur Parameter Attributes')}</h4>
      <div class="form-grid">
        <div class="field">
          <label for="attr_path">${t('Parameter Path')}</label>
          <input id="attr_path" class="mono" placeholder="Device.ManagementServer.PeriodicInformInterval">
        </div>
        <div class="field">
          <label for="attr_notification">${t('Notification')}</label>
          <select id="attr_notification">
            <option value="0">${t('Tidak ada notifikasi')}</option>
            <option value="1">${t('Passive')}</option>
            <option value="2">${t('Active')}</option>
            <option value="3">${t('Passive + Active')}</option>
          </select>
        </div>
        <div class="field">
          <label for="attr_access">${t('Access List (pisahkan koma)')}</label>
          <input id="attr_access" class="mono" placeholder="acs">
        </div>
        <div class="field">
          <label>&nbsp;</label>
          <label class="checkbox-row">
            <input id="attr_change" type="checkbox" checked>
            <span>${t('NotificationChange')}</span>
          </label>
        </div>
      </div>
      <div class="settings-actions">
        <button
          type="button"
          class="btn btn-sm"
          data-action="save-param-attributes"
          data-id="${esc(device.id)}">
          ${icon('save', 'icon-sm')} ${t('Kirim SetParameterAttributes')}
        </button>
      </div>
    </div>

    <h4 class="mt-14 mb-10">${t('Attributes tersimpan')}</h4>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>${t('Parameter Path')}</th>
            <th>${t('Notification')}</th>
            <th>${t('NotificationChange')}</th>
            <th>${t('Access List')}</th>
          </tr>
        </thead>
        <tbody>
          ${rows || `<tr><td colspan="4" class="empty-state">${t('Belum ada parameter attributes tersimpan.')}</td></tr>`}
        </tbody>
      </table>
    </div>`;
}
