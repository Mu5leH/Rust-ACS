import { $, api, toast } from '../core/api.js';
import { state } from '../core/state.js';
import { refresh } from '../core/actions.js';

function refreshIfDetail(delay) {
  setTimeout(() => {
    if (state.page === 'detail') refresh();
  }, delay);
}

function watchPingDiagnostics(id) {
  let attempts = 0;

  const poll = async () => {
    if (state.page !== 'detail' || state.deviceId !== id) return;

    attempts += 1;
    try {
      const response = await api(`/api/devices/${encodeURIComponent(id)}`);
      const device = response.device;
      const params = response.parameters || [];
      const prefix = device?.data_model === 'TR-181'
        ? 'Device.IP.Diagnostics.IPPing'
        : 'InternetGatewayDevice.IPPingDiagnostics';
      const diagnosticsState = params.find((p) => p.path === `${prefix}.DiagnosticsState`)?.value || '';

      if (diagnosticsState && diagnosticsState.toLowerCase() !== 'requested') {
        await refresh();
        if (diagnosticsState.toLowerCase() === 'complete') {
          const success = params.find((p) => p.path === `${prefix}.SuccessCount`)?.value || '0';
          const failure = params.find((p) => p.path === `${prefix}.FailureCount`)?.value || '0';
          toast(`Diagnostik selesai: ${success} OK / ${failure} gagal`, failure === '0' ? 'info' : 'error');
        } else {
          toast(`Diagnostik berstatus ${diagnosticsState}`, 'error');
        }
        return;
      }
    } catch (error) {
      console.error(error);
    }

    if (attempts < 15) {
      setTimeout(poll, 2000);
    } else {
      refreshIfDetail(0);
    }
  };

  setTimeout(poll, 3000);
}

async function refreshDevice(id) {
  const result = await api(`/api/devices/${encodeURIComponent(id)}/refresh`, { method: 'POST' });
  toast(result.ok
    ? `Refresh diantrekan: ${result.summon || 'OK'}`
    : (result.error || 'Refresh gagal'), result.ok ? 'info' : 'error');
}

async function addTag(id) {
  const input = $('#newTagInp');
  const tag = (input?.value || '').trim();
  if (!tag) return;

  const result = await api(`/api/devices/${encodeURIComponent(id)}/tags`, {
    method: 'POST',
    body: JSON.stringify({ tag }),
  });

  if (result.ok) {
    toast('Tag ditambahkan');
    await refresh();
  } else {
    toast(result.error || 'Gagal menambah tag', 'error');
  }
}

export const deviceDetailActions = {
  'set-detail-tab': async (el) => {
    state.tab = el.dataset.tab || 'summary';
    await refresh();
  },

  'toggle-detail-section': (el) => {
    const section = el.dataset.section;
    if (!section) return;

    const currentlyExpanded = state.detailSections[section] !== false;
    const expanded = !currentlyExpanded;
    state.detailSections[section] = expanded;

    el.setAttribute('aria-expanded', String(expanded));
    const body = document.getElementById(`detail-section-${section}`);
    if (body) body.hidden = !expanded;
    const chevron = el.querySelector('.detail-section-chevron');
    if (chevron) chevron.classList.toggle('open', expanded);
  },

  'edit-param': async (el) => {
    const id = el.dataset.id;
    const path = el.dataset.path;
    const currentValue = el.dataset.value || '';
    const newValue = prompt(`Edit parameter:\n${path}`, currentValue);
    if (newValue === null) return;

    const result = await api(`/api/devices/${encodeURIComponent(id)}/params`, {
      method: 'POST',
      body: JSON.stringify({
        params: [{ name: path, value: newValue }],
        summon: true,
      }),
    });

    if (result.ok) {
      toast(`Parameter dikirim: ${result.summon || 'OK'}`);
      refreshIfDetail(3500);
    } else {
      toast(result.error || 'Gagal mengirim parameter', 'error');
    }
  },

  'save-device-cr': async (el) => {
    const id = el.dataset.id;
    const result = await api(`/api/devices/${encodeURIComponent(id)}/cr-creds`, {
      method: 'POST',
      body: JSON.stringify({
        username: ($('#d_cr_user')?.value || '').trim(),
        password: ($('#d_cr_pass')?.value || '').trim(),
        push_to_modem: Boolean($('#d_cr_push')?.checked),
      }),
    });

    toast(result.ok ? (result.message || 'Kredensial disimpan') : (result.error || 'Gagal menyimpan'), result.ok ? 'info' : 'error');
    if (result.ok) await refresh();
  },

  'toggle-panel': (el) => {
    const panel = document.getElementById(el.dataset.target);
    if (panel) panel.hidden = !panel.hidden;
  },

  'apply-wan-preset': (el) => {
    const preset = el.dataset.preset;
    const bindBoxes = document.querySelectorAll('.aw-bind');
    bindBoxes.forEach((checkbox) => { checkbox.checked = false; });

    const setValue = (selector, value) => {
      const input = $(selector);
      if (input) input.value = value;
    };

    if (preset === 'pppoe') {
      setValue('#aw_slot_type', 'WANPPPConnection');
      setValue('#aw_mode', 'IP_Routed');
      setValue('#aw_svc', 'INTERNET');
      setValue('#aw_dhcp', 'true');
      bindBoxes.forEach((checkbox) => {
        if (checkbox.value.includes('LANEthernetInterfaceConfig.') || checkbox.value.endsWith('WLANConfiguration.1')) {
          checkbox.checked = true;
        }
      });
    } else if (preset === 'fh') {
      setValue('#aw_slot_type', 'WANPPPConnection');
      setValue('#aw_mode', 'PPPoE_Routed');
      setValue('#aw_svc', 'TR069,INTERNET');
      setValue('#aw_dhcp', 'true');
      bindBoxes.forEach((checkbox) => {
        if (
          checkbox.value.endsWith('LANEthernetInterfaceConfig.1')
          || checkbox.value.endsWith('WLANConfiguration.1')
          || checkbox.value.endsWith('WLANConfiguration.5')
        ) {
          checkbox.checked = true;
        }
      });
    } else if (preset === 'bridge_ppp') {
      setValue('#aw_slot_type', 'WANPPPConnection');
      setValue('#aw_mode', 'PPPoE_Bridged');
      setValue('#aw_svc', 'INTERNET');
      setValue('#aw_dhcp', 'false');
    } else if (preset === 'bridge_ip') {
      setValue('#aw_slot_type', 'WANIPConnection');
      setValue('#aw_mode', 'IP_Bridged');
      setValue('#aw_svc', 'INTERNET');
      setValue('#aw_dhcp', 'false');
    }

    toast('Template add WAN diterapkan');
  },

  'submit-add-wan': async (el) => {
    const id = el.dataset.id;
    const binds = [...document.querySelectorAll('.aw-bind:checked')]
      .map((checkbox) => checkbox.value)
      .join(',');
    const dhcpValue = $('#aw_dhcp')?.value || '';

    const result = await api(`/api/devices/${encodeURIComponent(id)}/add-wan`, {
      method: 'POST',
      body: JSON.stringify({
        slot_type: $('#aw_slot_type').value,
        wan_conn_dev: parseInt($('#aw_wcd').value || '1', 10),
        slot_index: parseInt($('#aw_idx').value || '1', 10),
        create_new_object: $('#aw_create').checked,
        conn_mode: $('#aw_mode').value,
        service_list: $('#aw_svc').value,
        vlan_id: $('#aw_vlan').value,
        pppoe_user: $('#aw_user').value,
        pppoe_pass: $('#aw_pass').value,
        bind_interfaces: binds,
        is_f670l: $('#aw_f670l').checked,
        dhcp_enable: dhcpValue === '' ? null : dhcpValue === 'true',
      }),
    });

    toast(result.ok
      ? `Add WAN diantrekan (${result.params_count} parameter): ${result.summon || 'OK'}`
      : (result.error || 'Gagal menambah WAN'), result.ok ? 'info' : 'error');
  },

  'open-add-port-mapping': () => {
    const panel = $('#addPortForwardBox');
    if (!panel) return;
    const setValue = (selector, value) => {
      const field = $(selector);
      if (field) field.value = value;
    };
    setValue('#pf_edit_object', '');
    setValue('#pf_name', '');
    setValue('#pf_proto', 'TCP');
    setValue('#pf_client', '');
    setValue('#pf_ext', '');
    setValue('#pf_ext_end', '');
    setValue('#pf_int', '');
    setValue('#pf_int_end', '');
    setValue('#pf_remote', '');
    const enabledBox = $('#pf_enabled');
    if (enabledBox) enabledBox.checked = true;
    const title = $('#pf_panel_title');
    if (title) title.textContent = 'Tambah aturan port forwarding';
    const btn = $('#pf_submit_btn');
    if (btn) btn.textContent = 'Kirim Add Port Forwarding & Summon';
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  'edit-port-mapping': (el) => {
    const panel = $('#addPortForwardBox');
    if (!panel) return;
    const setValue = (selector, value) => {
      const field = $(selector);
      if (field) field.value = value;
    };
    const data = el.dataset;
    setValue('#pf_edit_object', data.object || '');
    setValue('#pf_wan', data.wan || '');
    setValue('#pf_name', data.name || '');
    setValue('#pf_proto', data.proto || 'TCP');
    setValue('#pf_client', data.client || '');
    setValue('#pf_ext', data.ext || '');
    setValue('#pf_ext_end', data.extEnd || '');
    setValue('#pf_int', data.int || '');
    setValue('#pf_int_end', data.intEnd || '');
    setValue('#pf_remote', data.remote || '');
    const enabledBox = $('#pf_enabled');
    if (enabledBox) enabledBox.checked = data.enabled !== '0';
    const title = $('#pf_panel_title');
    if (title) title.textContent = `Edit aturan port forwarding: ${data.name || data.object || ''}`;
    const btn = $('#pf_submit_btn');
    if (btn) btn.textContent = 'Simpan Perubahan & Summon';
    panel.hidden = false;
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  },

  'delete-port-mapping': async (el) => {
    const id = el.dataset.id;
    const objectName = el.dataset.object || '';
    const label = el.dataset.label || objectName;
    if (!confirm(`Hapus aturan port forwarding "${label}"?`)) return;

    const result = await api(`/api/devices/${encodeURIComponent(id)}/delete-object`, {
      method: 'POST',
      body: JSON.stringify({ object_name: objectName }),
    });

    if (result.ok) {
      toast(`Hapus Port Forwarding dikirim: ${result.summon || 'OK'}`);
      refreshIfDetail(6000);
      refreshIfDetail(14000);
    } else {
      toast(result.error || 'Gagal menghapus port forwarding', 'error');
    }
  },

  'submit-add-port-mapping': async (el) => {
    const id = el.dataset.id;
    const editObject = ($('#pf_edit_object')?.value || '').trim();
    const extPort = parseInt($('#pf_ext')?.value || '', 10);
    const intPort = parseInt($('#pf_int')?.value || '', 10);
    const client = ($('#pf_client')?.value || '').trim();
    const extEndRaw = ($('#pf_ext_end')?.value || '').trim();
    const intEndRaw = ($('#pf_int_end')?.value || '').trim();

    if (!client) {
      toast('Isi IP tujuan internal terlebih dahulu', 'error');
      $('#pf_client')?.focus();
      return;
    }
    if (!Number.isFinite(extPort) || extPort < 1 || extPort > 65535
      || !Number.isFinite(intPort) || intPort < 1 || intPort > 65535) {
      toast('Port eksternal dan internal harus 1–65535', 'error');
      return;
    }

    const payload = {
      wan_base: $('#pf_wan')?.value || '',
      object_path: editObject || null,
      description: ($('#pf_name')?.value || '').trim(),
      protocol: $('#pf_proto')?.value || 'TCP',
      external_port: extPort,
      internal_port: intPort,
      internal_client: client,
      external_port_end: extEndRaw ? parseInt(extEndRaw, 10) : null,
      internal_port_end: intEndRaw ? parseInt(intEndRaw, 10) : null,
      remote_host: ($('#pf_remote')?.value || '').trim(),
      enabled: Boolean($('#pf_enabled')?.checked),
    };

    const endpoint = editObject ? 'update-port-mapping' : 'add-port-mapping';
    const result = await api(`/api/devices/${encodeURIComponent(id)}/${endpoint}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });

    if (result.ok) {
      toast(`${editObject ? 'Update' : 'Add'} Port Forwarding diantrekan (${result.params_count} parameter): ${result.summon || 'OK'}`);
      const panel = $('#addPortForwardBox');
      if (panel) panel.hidden = true;
      refreshIfDetail(6000);
      refreshIfDetail(14000);
    } else {
      toast(result.error || `Gagal ${editObject ? 'mengubah' : 'menambah'} port forwarding`, 'error');
    }
  },

  'delete-wan': async (el) => {
    const id = el.dataset.id;
    const objectName = el.dataset.object;
    if (!confirm('Yakin hapus slot WAN ini?\n' + objectName)) return;

    const result = await api(`/api/devices/${encodeURIComponent(id)}/delete-object`, {
      method: 'POST',
      body: JSON.stringify({ object_name: objectName }),
    });

    if (result.ok) {
      toast(`DeleteObject dikirim: ${result.summon || 'OK'}`);
      refreshIfDetail(3500);
    } else {
      toast(result.error || 'Gagal menghapus WAN', 'error');
    }
  },

  'fill-hotspot-preset': () => {
    const setValue = (selector, value) => {
      const input = $(selector);
      if (input) input.value = value;
    };
    setValue('#qw_slot', '2');
    setValue('#qw_en', 'true');
    setValue('#qw_sec', 'None');
    setValue('#qw_pass', '');
    if (!$('#qw_ssid')?.value) setValue('#qw_ssid', 'HOTSPOT');
    toast('Preset hotspot diterapkan');
  },

  'submit-quick-wlan': async (el) => {
    const id = el.dataset.id;
    const slot = parseInt($('#qw_slot')?.value || '2', 10);
    const enable = $('#qw_en')?.value || 'true';
    const ssid = ($('#qw_ssid')?.value || '').trim();
    const security = $('#qw_sec')?.value || 'None';
    const password = ($('#qw_pass')?.value || '').trim();
    const base = `InternetGatewayDevice.LANDevice.1.WLANConfiguration.${slot}`;

    const updates = [
      { name: `${base}.Enable`, value: enable, param_type: 'xsd:boolean' },
      { name: `${base}.BeaconType`, value: security, param_type: 'xsd:string' },
    ];
    if (ssid) updates.push({ name: `${base}.SSID`, value: ssid, param_type: 'xsd:string' });
    if (security !== 'None' && security !== 'Basic' && password) {
      updates.push({ name: `${base}.PreSharedKey.1.KeyPassphrase`, value: password, param_type: 'xsd:string' });
    }

    const result = await api(`/api/devices/${encodeURIComponent(id)}/params`, {
      method: 'POST',
      body: JSON.stringify({ params: updates, summon: true }),
    });

    if (result.ok) {
      toast(`WLAN ${slot} diantrekan (${updates.length} parameter): ${result.summon || 'OK'}`);
      const panel = $('#quickWlanBox');
      if (panel) panel.hidden = true;
      setTimeout(() => refreshDevice(id), 3500);
    } else {
      toast(result.error || 'Gagal mengubah WLAN', 'error');
    }
  },

  'submit-quick-user': async (el) => {
    const id = el.dataset.id;
    const vendor = el.dataset.vendor;
    const role = $('#u_role').value;
    const username = ($('#u_name').value || '').trim();
    const password = ($('#u_pass').value || '').trim();

    if (!username && !password) {
      toast('Isi username atau password baru terlebih dahulu');
      return;
    }

    const detected = state.detectedUserPaths || [];
    const pickPath = (candidates) => candidates.find((candidate) => detected.includes(candidate)) || candidates[0];
    const updates = [];

    if (role === 'super') {
      const userCandidates = vendor === 'huawei'
        ? ['InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.2.UserName']
        : vendor === 'fiberhome'
          ? ['InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebSuperUsername']
          : [
              'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.UserName',
              'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.Username',
              'InternetGatewayDevice.DeviceInfo.X_CMCC_TeleComAccount.Username',
              'InternetGatewayDevice.UserInterface.X_ZTE-COM_WebUserInfo.UserName',
              'InternetGatewayDevice.X_CU_Function.Web.AdminName',
              'InternetGatewayDevice.User.1.Username',
            ];
      const passCandidates = vendor === 'huawei'
        ? ['InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.2.Password']
        : vendor === 'fiberhome'
          ? ['InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebSuperPassword']
          : [
              'InternetGatewayDevice.DeviceInfo.X_CT-COM_TeleComAccount.Password',
              'InternetGatewayDevice.DeviceInfo.X_CMCC_TeleComAccount.Password',
              'InternetGatewayDevice.UserInterface.X_ZTE-COM_WebUserInfo.UserPassword',
              'InternetGatewayDevice.X_CU_Function.Web.AdminPassword',
              'InternetGatewayDevice.User.1.Password',
            ];

      if (username) updates.push({ name: pickPath(userCandidates), value: username });
      if (password) updates.push({ name: pickPath(passCandidates), value: password });
    } else {
      const userCandidates = vendor === 'huawei'
        ? ['InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.1.UserName']
        : vendor === 'fiberhome'
          ? ['InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebUsername']
          : [
              'InternetGatewayDevice.X_CT-COM_UserInfo.UserName',
              'InternetGatewayDevice.X_CU_Function.Web.UserName',
              'InternetGatewayDevice.UserInterface.X_ZTE-COM_WebUserInfo.UserName',
              'InternetGatewayDevice.User.2.Username',
            ];
      const passCandidates = vendor === 'huawei'
        ? ['InternetGatewayDevice.UserInterface.X_HW_WebUserInfo.1.Password']
        : vendor === 'fiberhome'
          ? ['InternetGatewayDevice.DeviceInfo.X_FH_Account.X_FH_WebUserInfo.WebPassword']
          : [
              'InternetGatewayDevice.X_CU_Function.Web.UserPassword',
              'InternetGatewayDevice.UserInterface.X_ZTE-COM_WebUserInfo.UserPassword',
              'InternetGatewayDevice.User.2.Password',
            ];

      if (username) updates.push({ name: pickPath(userCandidates), value: username });
      if (password) updates.push({ name: pickPath(passCandidates), value: password });
    }

    const result = await api(`/api/devices/${encodeURIComponent(id)}/params`, {
      method: 'POST',
      body: JSON.stringify({ params: updates, summon: true }),
    });

    if (result.ok) {
      toast(`Login web GUI ONT dikirim (${updates.length} parameter): ${result.summon || 'OK'}`);
      refreshIfDetail(3500);
    } else {
      toast(result.error || 'Gagal mengubah akun', 'error');
    }
  },

  'run-ping': async (el) => {
    const id = el.dataset.id;
    const host = ($('#pg_host').value || '8.8.8.8').trim();
    const count = parseInt($('#pg_cnt').value || '4', 10);
    toast(`Menjalankan ping ke ${host} dari ONT...`);

    const result = await api(`/api/devices/${encodeURIComponent(id)}/ping`, {
      method: 'POST',
      body: JSON.stringify({ host, count }),
    });

    if (result.ok) {
      toast(`Ping dikirim (${result.summon || 'OK'}). Menunggu hasil diagnostik...`);
      watchPingDiagnostics(id);
    } else {
      toast(result.error || 'Ping gagal', 'error');
    }
  },

  'add-tag': (el) => addTag(el.dataset.id),

  'remove-tag': async (el) => {
    const id = el.dataset.id;
    const tag = el.dataset.tag;
    await fetch(`/api/devices/${encodeURIComponent(id)}/tags/${encodeURIComponent(tag)}`, {
      method: 'DELETE',
    });
    toast('Tag dihapus');
    await refresh();
  },

  'refresh-device': async (el) => {
    await refreshDevice(el.dataset.id);
  },

  'full-scan-device': async (el) => {
    const id = el.dataset.id;
    toast('Memulai full scan root parameter ONU...');
    const result = await api(`/api/devices/${encodeURIComponent(id)}/full-scan`, { method: 'POST' });
    if (result.ok) {
      toast(`Full scan (${result.root}) diantrekan: ${result.summon || 'OK'}`);
      refreshIfDetail(5000);
    } else {
      toast(result.error || 'Full scan gagal', 'error');
    }
  },

  'push-firmware': async (el) => {
    const id = el.dataset.id;
    const url = prompt('Masukkan URL HTTP file firmware (.bin / .img):', 'http://192.168.8.8:7557/files/');
    if (!url) return;

    const result = await api(`/api/devices/${encodeURIComponent(id)}/download`, {
      method: 'POST',
      body: JSON.stringify({ url }),
    });

    toast(result.ok
      ? `Push firmware dikirim: ${result.summon || 'OK'}`
      : (result.error || 'Push firmware gagal'), result.ok ? 'info' : 'error');
  },

  'reboot-device': async (el) => {
    const id = el.dataset.id;
    if (!confirm('Yakin reboot ONT ini?')) return;

    const result = await api(`/api/devices/${encodeURIComponent(id)}/reboot`, { method: 'POST' });
    toast(result.ok
      ? `Reboot diantrekan: ${result.summon || 'OK'}`
      : (result.error || 'Reboot gagal'), result.ok ? 'info' : 'error');
  },

  'factory-reset-device': async (el) => {
    const id = el.dataset.id;
    if (!confirm('PERINGATAN: factory reset akan menghapus semua pengaturan modem. Lanjutkan?')) return;

    const result = await api(`/api/devices/${encodeURIComponent(id)}/factory-reset`, { method: 'POST' });
    toast(result.ok
      ? `Factory reset dikirim: ${result.summon || 'OK'}`
      : (result.error || 'Factory reset gagal'), result.ok ? 'info' : 'error');
  },

  'filter-params': (el) => {
    const query = el.value.toLowerCase();
    document.querySelectorAll('#pTable tbody tr').forEach((row) => {
      row.style.display = row.textContent.toLowerCase().includes(query) ? '' : 'none';
    });
  },
};
