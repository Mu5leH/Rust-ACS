import { esc } from '../../../core/utils.js';
import { icon } from '../../../core/icons.js';
import { localeCode, t } from '../../../core/i18n.js';
import {
  DEFAULT_TIMEZONE,
  formatDateTimeInZone,
  getTimezone,
  isValidTimezone,
  timezoneLabel,
  timezoneOptionsHtml,
} from '../../../core/time.js';

export function renderTimezoneSection(settings) {
  const saved = isValidTimezone(settings.timezone)
    ? settings.timezone
    : getTimezone() || DEFAULT_TIMEZONE;
  const preview = formatDateTimeInZone(new Date(), saved, localeCode(), { withZone: true });

  return `
    <section class="panel settings-span-12">
      <div class="panel-head">
        <div>
          <h2>${t('Zona waktu & waktu sistem')}</h2>
          <p>${t('Atur zona waktu untuk menampilkan jam dan stempel waktu di panel.')}</p>
        </div>
        <span class="tag tag-info" id="timezoneBadge">${esc(timezoneLabel(saved))}</span>
      </div>
      <div class="panel-body">
        <div class="form-grid">
          <div class="field">
            <label for="s_timezone">${t('Zona waktu')}</label>
            <select id="s_timezone" data-change="preview-timezone">
              ${timezoneOptionsHtml(saved, {
                indonesia: t('Indonesia'),
                utc: t('UTC'),
                others: t('Zona waktu lainnya'),
              })}
            </select>
            <p class="field-hint">${t('Data disimpan dalam UTC lalu dikonversi ke zona waktu ini saat ditampilkan di panel.')}</p>
          </div>
          <div class="field">
            <label>${t('Pratinjau waktu lokal')}</label>
            <div class="mono" id="timezonePreview">${esc(preview)}</div>
            <p class="field-hint">${t('Contoh tampilan waktu untuk zona waktu yang dipilih.')}</p>
          </div>
        </div>
        <div class="settings-actions">
          <button type="button" class="btn btn-sm" data-action="save-settings">
            ${icon('save', 'icon-sm')} ${t('Simpan zona waktu')}
          </button>
        </div>
      </div>
    </section>`;
}
