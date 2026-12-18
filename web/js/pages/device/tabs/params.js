import { esc } from '../../../core/utils.js';
import { t } from '../../../core/i18n.js';

export function renderParamsTab({ params, editButton }) {
  const rows = params.map((param) => {
    const writable = param.writable !== false;
    return `
    <tr>
      <td>${writable ? editButton(param.path, param.value) : `<span class="tag tag-off">${t('Read-only')}</span>`}</td>
      <td class="mono">${esc(param.path)}</td>
      <td class="mono">${esc(param.value)}</td>
      <td class="mono muted">${esc(param.param_type)}</td>
      <td><span class="tag ${writable ? 'tag-on' : 'tag-warn'}">${writable ? t('Writable') : t('Read-only')}</span></td>
    </tr>`;
  }).join('');

  return `
    <input
      id="paramFilterInput"
      class="input-search gap-bottom"
      type="search"
      placeholder="${t('Filter nama parameter TR-069...')}"
      data-input="filter-params">
    <div class="table-wrap tall">
      <table id="pTable">
        <thead>
          <tr>
            <th>${t('Edit')}</th>
            <th>${t('Parameter Path')}</th>
            <th>${t('Value')}</th>
            <th>${t('Type')}</th>
            <th>${t('Writable')}</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
