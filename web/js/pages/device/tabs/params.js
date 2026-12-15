import { esc } from '../../../core/utils.js';

export function renderParamsTab({ params, editButton }) {
  const rows = params.map((param) => `
    <tr>
      <td>${editButton(param.path, param.value)}</td>
      <td class="mono">${esc(param.path)}</td>
      <td class="mono">${esc(param.value)}</td>
      <td class="mono muted">${esc(param.param_type)}</td>
    </tr>`).join('');

  return `
    <input
      id="paramFilterInput"
      class="input-search gap-bottom"
      type="search"
      placeholder="Filter nama parameter TR-069..."
      data-input="filter-params">
    <div class="table-wrap tall">
      <table id="pTable">
        <thead>
          <tr>
            <th>Edit</th>
            <th>Parameter Path</th>
            <th>Value</th>
            <th>Type</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
      </table>
    </div>`;
}
