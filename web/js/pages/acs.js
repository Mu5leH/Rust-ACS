import { api } from '../core/api.js';
import { icon } from '../core/icons.js';
import { renderPagination } from '../core/pagination.js';
import { state } from '../core/state.js';
import { esc } from '../core/utils.js';

function renderScriptManager(items, tab) {
  const isVp = tab === 'vparams';
  const label = isVp ? 'Virtual Parameter' : 'Provision';
  const filtered = items.filter((item) => {
    if (!state.acsSearch) return true;
    return item._id.toLowerCase().includes(state.acsSearch.toLowerCase());
  });

  const templates = isVp
    ? `
      <button type="button" class="template-chip" data-action="apply-acs-template" data-template="vp_rx">RXPower universal</button>
      <button type="button" class="template-chip" data-action="apply-acs-template" data-template="vp_temp">Suhu transceiver</button>
      <button type="button" class="template-chip" data-action="apply-acs-template" data-template="vp_ssid">WiFi SSID 1</button>
      <button type="button" class="template-chip" data-action="apply-acs-template" data-template="vp_pppoe">PPPoE username</button>`
    : `
      <button type="button" class="template-chip" data-action="apply-acs-template" data-template="prov_60s">Set inform 60 detik</button>
      <button type="button" class="template-chip" data-action="apply-acs-template" data-template="prov_ref">Auto refresh RX &amp; SSID</button>`;

  return `
    <div class="acs-split">
      <section class="acs-editor">
        <div class="acs-pane-head">
          <div>
            <h2>Editor ${label}</h2>
            <p>Pilih template cepat atau tulis script sendiri.</p>
          </div>
        </div>
        <div class="acs-pane-body">
          <div class="template-group">
            <span class="section-label">Template cepat</span>
            <div class="template-list">${templates}</div>
          </div>

          <div class="field mb-10">
            <label for="acs_s_id">Nama ${label} (_id)</label>
            <input id="acs_s_id" class="mono" placeholder="${isVp ? 'RXPower' : 'bootstrap'}">
          </div>
          <div class="field mb-12">
            <label for="acs_s_code">Script ${label}</label>
            <textarea
              id="acs_s_code"
              class="mono template-textarea"
              rows="8"
              placeholder="Pilih template atau tulis script..."></textarea>
          </div>
          <div class="row-wrap">
            <button type="button" class="btn btn-sm" data-action="save-acs-script" data-kind="${tab}">
              ${icon('save', 'icon-sm')} Simpan ${label}
            </button>
            <button type="button" class="btn btn-ghost btn-sm" data-action="reset-acs-form">Reset form</button>
          </div>
        </div>
      </section>

      <section class="acs-data">
        <div class="acs-pane-head">
          <div>
            <h2>Daftar ${label}</h2>
            <p>${filtered.length} dari ${items.length} item ditampilkan</p>
          </div>
          <input
            id="acsSearchInput"
            class="input-search acs-search"
            type="search"
            placeholder="Cari nama ${label}..."
            aria-label="Cari ${label}"
            value="${esc(state.acsSearch)}"
            data-input="search-acs">
        </div>

        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Aksi</th>
                <th>Nama (_id)</th>
                <th>Cuplikan script</th>
              </tr>
            </thead>
            <tbody>
              ${filtered.length === 0
                ? `<tr><td colspan="3" class="empty-state">Tidak ada ${label} yang cocok.</td></tr>`
                : filtered.map((item) => `
                    <tr>
                      <td>
                        <div class="row row-actions">
                          <button
                            type="button"
                            class="btn btn-ghost btn-sm"
                            title="Edit"
                            data-action="edit-acs-script"
                            data-kind="${tab}"
                            data-id="${esc(item._id)}">
                            ${icon('edit', 'icon-sm')}
                          </button>
                          <button
                            type="button"
                            class="btn btn-ghost btn-sm btn-danger-ghost"
                            title="Hapus"
                            data-action="delete-acs-item"
                            data-kind="${tab}"
                            data-id="${esc(item._id)}">
                            ${icon('trash', 'icon-sm')}
                          </button>
                        </div>
                      </td>
                      <td class="mono"><strong>${esc(item._id)}</strong></td>
                      <td><code class="script-preview">${esc((item.script || '').slice(0, 110))}</code></td>
                    </tr>`).join('')}
            </tbody>
          </table>
        </div>
      </section>
    </div>`;
}

function renderPresetsManager(presets) {
  const rows = presets.map((preset, index) => `
    <tr>
      <td>
        <div class="row row-actions">
          <button
            type="button"
            class="btn btn-ghost btn-sm"
            title="Edit"
            data-action="edit-acs-preset"
            data-index="${index}">
            ${icon('edit', 'icon-sm')}
          </button>
          <button
            type="button"
            class="btn btn-ghost btn-sm btn-danger-ghost"
            title="Hapus"
            data-action="delete-acs-item"
            data-kind="presets"
            data-id="${esc(preset._id)}">
            ${icon('trash', 'icon-sm')}
          </button>
        </div>
      </td>
      <td class="mono"><strong>${esc(preset._id)}</strong></td>
      <td class="mono">${esc(preset.weight)}</td>
      <td class="mono fs-11">${esc(JSON.stringify(preset.events))}</td>
      <td class="mono fs-11">${esc(JSON.stringify(preset.configurations))}</td>
    </tr>`).join('');

  return `
    <div class="acs-split acs-split-wide">
      <section class="acs-editor">
        <div class="acs-pane-head">
          <div>
            <h2>Builder preset</h2>
            <p>Susun pemicu dan aksi otomatis untuk perangkat.</p>
          </div>
        </div>
        <div class="acs-pane-body">
          <div class="template-group">
            <span class="section-label">Template cepat</span>
            <div class="template-list">
              <button type="button" class="template-chip" data-action="apply-preset-template" data-template="inform60">Inform 60 detik</button>
              <button type="button" class="template-chip" data-action="apply-preset-template" data-template="bootstrap">Bootstrap awal</button>
              <button type="button" class="template-chip" data-action="apply-preset-template" data-template="tag_zte">Auto tag ZTE</button>
            </div>
          </div>

          <div class="form-grid">
            <div class="field">
              <label for="pr_id">Nama preset (_id)</label>
              <input id="pr_id" class="mono" placeholder="inform-60s">
            </div>
            <div class="field">
              <label for="pr_ev_sel">Event pemicu</label>
              <select id="pr_ev_sel" data-change="sync-preset-visual">
                <option value='{"2 PERIODIC":true}'>2 PERIODIC (setiap Inform berkala)</option>
                <option value='{"0 BOOTSTRAP":true}'>0 BOOTSTRAP (saat modem baru konek)</option>
                <option value='{"1 BOOT":true}'>1 BOOT (saat modem reboot)</option>
                <option value='{"4 VALUE CHANGE":true}'>4 VALUE CHANGE (saat parameter berubah)</option>
                <option value='{}'>Semua event (selalu jalan)</option>
              </select>
            </div>
            <div class="field">
              <label for="pr_act_type">Jenis aksi otomatis</label>
              <select id="pr_act_type" data-change="sync-preset-visual">
                <option value="value">Set parameter value</option>
                <option value="provision">Jalankan provision</option>
                <option value="add_tag">Tambah tag ke ONT</option>
              </select>
            </div>
            <div class="field">
              <label for="pr_act_name">Target parameter / provision / tag</label>
              <input
                id="pr_act_name"
                class="mono"
                value="InternetGatewayDevice.ManagementServer.PeriodicInformInterval"
                data-input="sync-preset-visual">
            </div>
            <div class="field">
              <label for="pr_act_val">Nilai (khusus set parameter)</label>
              <input id="pr_act_val" class="mono" value="60" data-input="sync-preset-visual">
            </div>
            <div class="field">
              <label for="pr_w">Weight / prioritas</label>
              <input id="pr_w" type="number" value="0">
            </div>
          </div>

          <details class="advanced-box">
            <summary>Mode lanjut (JSON raw events &amp; configurations)</summary>
            <div class="form-grid mt-8">
              <div class="field">
                <label for="pr_ch">Channel</label>
                <input id="pr_ch" class="mono">
              </div>
              <div class="field">
                <label for="pr_pre">Precondition</label>
                <input id="pr_pre" class="mono">
              </div>
              <div class="field">
                <label for="pr_ev">Events JSON</label>
                <input id="pr_ev" class="mono" value='{"2 PERIODIC":true}'>
              </div>
              <div class="field">
                <label for="pr_cfg">Configurations JSON</label>
                <input id="pr_cfg" class="mono" value='[{"type":"value","name":"InternetGatewayDevice.ManagementServer.PeriodicInformInterval","value":"60"}]'>
              </div>
            </div>
          </details>

          <button type="button" class="btn btn-sm" data-action="save-acs-preset">
            ${icon('save', 'icon-sm')} Simpan preset
          </button>
        </div>
      </section>

      <section class="acs-data">
        <div class="acs-pane-head">
          <div>
            <h2>Preset tersimpan</h2>
            <p>${presets.length} preset terdaftar</p>
          </div>
        </div>
        <div class="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Aksi</th>
                <th>ID Preset</th>
                <th>Weight</th>
                <th>Events</th>
                <th>Configurations</th>
              </tr>
            </thead>
            <tbody>
              ${presets.length === 0
                ? '<tr><td colspan="5" class="empty-state">Belum ada preset.</td></tr>'
                : rows}
            </tbody>
          </table>
        </div>
      </section>
    </div>`;
}

function renderFiles(files) {
  return `
    <div class="acs-view">
      <div class="acs-pane-head">
        <div>
          <h2>File firmware</h2>
          <p>File yang tersimpan di endpoint NBI dan siap dikirim ke perangkat.</p>
        </div>
        <span class="page-count">${files.length} file</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Aksi</th>
              <th>Filename</th>
              <th>Type</th>
              <th>OUI / Product</th>
              <th>Version</th>
              <th>Size</th>
            </tr>
          </thead>
          <tbody>
            ${files.length === 0
              ? '<tr><td colspan="6" class="empty-state">Unggah firmware melalui NBI: <code>PUT http://&lt;ip&gt;:7557/files/&lt;namafile&gt;</code></td></tr>'
              : files.map((file) => `
                  <tr>
                    <td>
                      <button
                        type="button"
                        class="btn btn-ghost btn-sm btn-danger-ghost"
                        title="Hapus"
                        data-action="delete-acs-item"
                        data-kind="files"
                        data-id="${esc(file._id)}">
                        ${icon('trash', 'icon-sm')}
                      </button>
                    </td>
                    <td class="mono"><strong>${esc(file._id)}</strong></td>
                    <td>${esc(file.file_type)}</td>
                    <td class="mono">${esc(file.oui)} ${esc(file.product_class)}</td>
                    <td class="mono">${esc(file.version)}</td>
                    <td class="mono">${esc(file.size)} B</td>
                  </tr>`).join('')}
          </tbody>
        </table>
      </div>
    </div>`;
}

function renderTasks(tasksPage) {
  const tasks = tasksPage.items || [];
  const total = tasksPage.total || 0;
  const pagination = renderPagination({
    page: state.acsTaskPage,
    totalPages: tasksPage.total_pages || 0,
    total,
    limit: state.acsTaskLimit,
    action: 'set-acs-task-page',
    limitChange: 'set-acs-task-limit',
  });

  return `
    <div class="acs-view">
      <div class="acs-pane-head">
        <div>
          <h2>Antrean task</h2>
          <p>Aktivitas yang dijadwalkan atau sudah diproses ACS.</p>
        </div>
        <span class="page-count">${total} task</span>
      </div>
      <div class="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Waktu</th>
              <th>Device</th>
              <th>Task</th>
              <th>Status</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            ${tasks.length === 0
              ? '<tr><td colspan="5" class="empty-state">Belum ada task.</td></tr>'
              : tasks.map((task) => `
                  <tr>
                    <td class="mono">${esc(task.created_at)}</td>
                    <td class="mono">${esc(task.device_id)}</td>
                    <td><strong>${esc(task.task_type)}</strong></td>
                    <td><span class="tag tag-info">${esc(task.status)}</span></td>
                    <td>${esc(task.result || '-')}</td>
                  </tr>`).join('')}
          </tbody>
        </table>
      </div>
      ${pagination}
    </div>`;
}

export async function renderAcs(view) {
  const [presets, provisions, vparams, files, tasksPage] = await Promise.all([
    api('/api/acs/presets'),
    api('/api/acs/provisions'),
    api('/api/acs/virtual_parameters'),
    api('/api/acs/files'),
    api(`/api/tasks?page=${state.acsTaskPage}&limit=${state.acsTaskLimit}`),
  ]);

  state.acsPresets = presets;
  state.acsProvisions = provisions;
  state.acsVparams = vparams;
  state.acsTaskPage = tasksPage.page || 1;

  const tabs = [
    ['vparams', 'Virtual Parameters', vparams.length],
    ['provisions', 'Provisions', provisions.length],
    ['presets', 'Presets', presets.length],
    ['files', 'Files', files.length],
    ['tasks', 'Tasks', tasksPage.total || 0],
  ];

  let body = '';
  if (state.acsTab === 'vparams') body = renderScriptManager(vparams, 'vparams');
  else if (state.acsTab === 'provisions') body = renderScriptManager(provisions, 'provisions');
  else if (state.acsTab === 'presets') body = renderPresetsManager(presets);
  else if (state.acsTab === 'files') body = renderFiles(files);
  else body = renderTasks(tasksPage);

  view.innerHTML = `
    <div class="page acs-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Otomasi &amp; provisioning</h1>
          <p>Kelola virtual parameter, provision, preset, firmware, dan antrean task ACS.</p>
        </div>
        <div class="page-header-actions">
          <span class="tag tag-on">NBI :7557 aktif</span>
        </div>
      </header>

      <section class="panel acs-panel">
        <div class="acs-tabs-wrap">
          <nav class="acs-tabs" aria-label="Bagian ACS">
            ${tabs.map(([key, label, count]) => `
              <button
                type="button"
                class="acs-tab ${state.acsTab === key ? 'active' : ''}"
                data-action="set-acs-tab"
                data-tab="${key}">
                ${label}
                <span class="acs-tab-count">${count}</span>
              </button>`).join('')}
          </nav>
        </div>
        <div id="acsBody" class="acs-body">${body}</div>
      </section>
    </div>`;
}

export { renderTasks };
