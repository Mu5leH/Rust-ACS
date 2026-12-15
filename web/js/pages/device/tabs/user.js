import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { state } from '../../../core/state.js';

const KNOWN_USERS = [
  ['SuperAdmin User (ZTE)', 'InternetGatewayDevice.UserInterface.X_ZTE-COM_WebUserInfo.UserName'],
  ['SuperAdmin Pass (ZTE)', 'InternetGatewayDevice.UserInterface.X_ZTE-COM_WebUserInfo.UserPassword'],
  ['SuperAdmin User (CMCC)', 'InternetGatewayDevice.DeviceInfo.X_CMCC_TeleComAccount.Username'],
  ['SuperAdmin Pass (CMCC)', 'InternetGatewayDevice.DeviceInfo.X_CMCC_TeleComAccount.Password'],
  ['TeleCom Enable (CT-COM)', 'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.Enable'],
  ['SuperAdmin User (CT-COM)', 'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.UserName'],
  ['SuperAdmin User (CT-COM)', 'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.Username'],
  ['SuperAdmin Pass (CT-COM)', 'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.Password'],
  ['User Biasa (CT-COM)', 'InternetGatewayDevice.X_CT-COM_UserInfo.UserName'],
  ['SuperAdmin User (Huawei)', 'InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.2.UserName'],
  ['SuperAdmin Pass (Huawei)', 'InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.2.Password'],
  ['User Biasa (Huawei)', 'InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.1.UserName'],
  ['Pass Biasa (Huawei)', 'InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.1.Password'],
  ['SuperAdmin User (FiberHome)', 'InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebSuperUsername'],
  ['SuperAdmin Pass (FiberHome)', 'InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebSuperPassword'],
  ['User Biasa (FiberHome)', 'InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebUsername'],
  ['Pass Biasa (FiberHome)', 'InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebPassword'],
  ['Admin User (CU/ZICG)', 'InternetGatewayDevice.X_CU_Function.Web.AdminName'],
  ['Admin Pass (CU/ZICG)', 'InternetGatewayDevice.X_CU_Function.Web.AdminPassword'],
  ['User Biasa (CU/ZICG)', 'InternetGatewayDevice.X_CU_Function.Web.UserName'],
  ['Pass Biasa (CU/ZICG)', 'InternetGatewayDevice.X_CU_Function.Web.UserPassword'],
  ['SuperAdmin User (Nokia/Std)', 'InternetGatewayDevice.User.1.Username'],
  ['SuperAdmin Pass (Nokia/Std)', 'InternetGatewayDevice.User.1.Password'],
  ['User Biasa (Nokia/Std)', 'InternetGatewayDevice.User.2.Username'],
  ['Pass Biasa (Nokia/Std)', 'InternetGatewayDevice.User.2.Password'],
];

export function renderUserTab({ device, params, pmap, editCell, webIp }) {
  const seenPaths = new Set();
  const detected = [];

  KNOWN_USERS.forEach(([label, path]) => {
    if (pmap[path] !== undefined && !seenPaths.has(path)) {
      seenPaths.add(path);
      detected.push([label, path]);
    }
  });

  params.forEach((param) => {
    const lowerPath = param.path.toLowerCase();
    const isAccountPath = lowerPath.includes('telecomaccount')
      || lowerPath.includes('webuserinfo')
      || lowerPath.includes('x_cu_function.web')
      || lowerPath.includes('x_ct-com_userinfo');

    if (!seenPaths.has(param.path) && isAccountPath) {
      seenPaths.add(param.path);
      detected.push([param.path.split('.').slice(-2).join('.'), param.path]);
    }
  });

  state.detectedUserPaths = detected.map((item) => item[1]);
  const rows = detected.length > 0 ? detected : KNOWN_USERS.slice(0, 6);

  return `
    <div class="subpanel">
      <div class="row-between gap-bottom">
        <h4>Ubah login web GUI ONT</h4>
        ${webIp
          ? `<a href="http://${esc(webIp)}" target="_blank" rel="noopener" class="btn btn-ghost btn-sm">
              ${icon('ext', 'icon-sm')} Buka web GUI (${esc(webIp)})
            </a>`
          : ''}
      </div>
      <div class="form-grid gap-bottom">
        <div class="field">
          <label for="u_role">Role akun</label>
          <select id="u_role">
            <option value="super">SuperAdmin (admin penuh)</option>
            <option value="user">User biasa</option>
          </select>
        </div>
        <div class="field">
          <label for="u_name">Username baru (opsional)</label>
          <input id="u_name" class="mono" placeholder="Kosongkan jika hanya ubah password">
        </div>
        <div class="field">
          <label for="u_pass">Password baru</label>
          <input id="u_pass" class="mono" placeholder="Masukkan password login ONT baru">
        </div>
      </div>
      <button
        type="button"
        class="btn btn-sm"
        data-action="submit-quick-user"
        data-id="${esc(device.id)}"
        data-vendor="${esc(device.vendor_profile)}">
        ${icon('save', 'icon-sm')} Terapkan ke ONT &amp; Summon
      </button>
    </div>

    <h4 class="mb-10">Parameter akun web GUI terdeteksi (${detected.length})</h4>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>Akun / Label</th>
            <th>Nilai</th>
            <th>TR-069 Path</th>
          </tr>
        </thead>
        <tbody>
          ${rows.map(([label, path]) => `
            <tr>
              <td><strong>${esc(label)}</strong></td>
              <td>${editCell(path, pmap[path])}</td>
              <td class="mono muted fs-11">${esc(path)}</td>
            </tr>`).join('')}
        </tbody>
      </table>
    </div>`;
}
