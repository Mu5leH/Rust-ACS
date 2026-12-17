import { esc } from '../../../core/utils.js';
import { t } from '../../../core/i18n.js';

export function renderLanTab({ params, pmap, editCell }) {
  const lhBase = 'InternetGatewayDevice.LANDevice.1.LANHostConfigManagement';
  const ethMap = {};
  const hostMap = {};

  params.forEach((param) => {
    const ethMatch = param.path.match(
      /^(InternetGatewayDevice\.LANDevice\.1\.LANEthernetInterfaceConfig\.(\d+))\.(.+)$/
    );
    if (ethMatch) {
      const index = parseInt(ethMatch[2], 10);
      ethMap[index] = ethMap[index] || { base: ethMatch[1], idx: index, leaves: {} };
      ethMap[index].leaves[ethMatch[3]] = param.value;
    }

    const hostMatch = param.path.match(/Hosts\.Host\.(\d+)\.(.+)$/);
    if (hostMatch) {
      hostMap[hostMatch[1]] = hostMap[hostMatch[1]] || { idx: hostMatch[1] };
      hostMap[hostMatch[1]][hostMatch[2]] = param.value;
    }
  });

  const ethernetPorts = Object.values(ethMap).sort((a, b) => a.idx - b.idx);
  const hosts = Object.values(hostMap);

  const ethRows = ethernetPorts.map((port) => `
    <tr>
      <td><strong>LAN ${port.idx}</strong></td>
      <td>${editCell(port.base + '.Enable', port.leaves.Enable)}</td>
      <td>
        ${port.leaves.Status === 'Up'
          ? `<span class="tag tag-on">${t('Up')}</span>`
          : `<span class="tag tag-warn">${esc(port.leaves.Status || '-')}</span>`}
      </td>
      <td class="mono">${esc(port.leaves.MaxBitRate || '-')}</td>
      <td class="mono">${esc(port.leaves.DuplexMode || '-')}</td>
      <td class="mono">${esc(port.leaves.MACAddress || '-')}</td>
    </tr>`).join('');

  const hostRows = hosts.map((host) => `
    <tr>
      <td class="mono">${esc(host.idx)}</td>
      <td><strong>${esc(host.HostName || '-')}</strong></td>
      <td class="mono">${esc(host.IPAddress || '-')}</td>
      <td class="mono">${esc(host.MACAddress || '-')}</td>
      <td>
        ${host.Active === '1' || host.Active === 'true'
          ? `<span class="tag tag-on">${t('Aktif')}</span>`
          : `<span class="tag tag-warn">${esc(host.Active || '-')}</span>`}
        <small class="mono muted">${esc(host.InterfaceType || '')}</small>
      </td>
    </tr>`).join('');

  return `
    <h4 class="mb-10">${t('Konfigurasi IP LAN & DHCP server')}</h4>
    <div class="table-wrap gap-bottom">
      <table>
        <tbody>
          <tr>
            <th class="w-210">${t('IP Modem (LAN)')}</th>
            <td>${editCell(lhBase + '.IPInterface.1.IPInterfaceIPAddress', pmap[lhBase + '.IPInterface.1.IPInterfaceIPAddress'])}</td>
            <th class="w-210">${t('Subnet Mask')}</th>
            <td>${editCell(lhBase + '.IPInterface.1.IPInterfaceSubnetMask', pmap[lhBase + '.IPInterface.1.IPInterfaceSubnetMask'])}</td>
          </tr>
          <tr>
            <th>${t('DHCP Server Enable')}</th>
            <td>${editCell(lhBase + '.DHCPServerEnable', pmap[lhBase + '.DHCPServerEnable'])}</td>
            <th>${t('DNS Servers')}</th>
            <td>${editCell(lhBase + '.DNSServers', pmap[lhBase + '.DNSServers'])}</td>
          </tr>
          <tr>
            <th>${t('DHCP Pool Start')}</th>
            <td>${editCell(lhBase + '.MinAddress', pmap[lhBase + '.MinAddress'])}</td>
            <th>${t('DHCP Pool End')}</th>
            <td>${editCell(lhBase + '.MaxAddress', pmap[lhBase + '.MaxAddress'])}</td>
          </tr>
        </tbody>
      </table>
    </div>

    <h4 class="mb-10">${t('Port Ethernet LAN ({count})', { count: ethernetPorts.length })}</h4>
    <div class="table-wrap gap-bottom">
      <table>
        <thead>
          <tr>
            <th>${t('Port')}</th>
            <th>${t('Enable')}</th>
            <th>${t('Status')}</th>
            <th>${t('Speed (BitRate)')}</th>
            <th>${t('Duplex')}</th>
            <th>${t('MAC')}</th>
          </tr>
        </thead>
        <tbody>
          ${ethernetPorts.length === 0
            ? `<tr><td colspan="6" class="empty-state">${t('Belum ada data port LAN. Refresh perangkat untuk menarik status.')}</td></tr>`
            : ethRows}
        </tbody>
      </table>
    </div>

    <h4 class="mb-10">${t('Client / host terhubung ({count})', { count: hosts.length })}</h4>
    <div class="table-wrap">
      <table>
        <thead>
          <tr>
            <th>#</th>
            <th>${t('Host Name')}</th>
            <th>${t('IP Address')}</th>
            <th>${t('MAC Address')}</th>
            <th>${t('Status / Interface')}</th>
          </tr>
        </thead>
        <tbody>
          ${hosts.length === 0
            ? `<tr><td colspan="5" class="empty-state">${t('Belum ada daftar host.')}</td></tr>`
            : hostRows}
        </tbody>
      </table>
    </div>`;
}
