import { icon } from '../core/icons.js';

export function renderImport(view) {
  view.innerHTML = `
    <div class="page import-page">
      <header class="page-header">
        <div class="page-header-copy">
          <h1>Impor data GenieACS</h1>
          <p>Salin perangkat ONT, parameter TR-069, dan konfigurasi terkait dari endpoint NBI.</p>
        </div>
      </header>

      <div class="import-layout">
        <section class="panel">
          <div class="panel-head">
            <div>
              <h2>Endpoint sumber</h2>
              <p>Masukkan alamat NBI server GenieACS yang dapat dijangkau dari panel ini.</p>
            </div>
          </div>
          <div class="panel-body">
            <div class="field">
              <label for="imp_url">GenieACS NBI endpoint</label>
              <input id="imp_url" class="mono" value="http://192.168.8.89:7557" placeholder="http://host:7557">
            </div>
            <p class="field-hint">Proses impor dapat berlangsung beberapa saat bergantung jumlah perangkat di server sumber.</p>
            <div class="import-actions">
              <button type="button" class="btn" data-action="do-import">
                ${icon('upload', 'icon-sm')} Mulai impor
              </button>
            </div>
          </div>
        </section>

        <aside class="panel">
          <div class="panel-head">
            <div>
              <h2>Cakupan sinkronisasi</h2>
              <p>Data yang ditarik ke panel saat proses impor berjalan.</p>
            </div>
          </div>
          <div class="panel-body">
            <ul class="check-list">
              <li>Perangkat ONT beserta parameter TR-069 dan nilai telemetri.</li>
              <li>Redaman optik, suhu transceiver, PPPoE, dan informasi WAN.</li>
              <li>Preset, provision, serta virtual parameter dari server sumber.</li>
              <li>File firmware dan riwayat task yang tersedia di NBI.</li>
            </ul>
          </div>
        </aside>
      </div>
    </div>`;
}
