import { $ } from './api.js';
import { state } from './state.js';

export function updateAutoPollUi() {
  const button = $('#autoPollBtn');
  const label = $('#autoPollLabel');
  if (!button || !label) return;

  const selectedCount = state.selectedDeviceIds.size;
  const heldBySelection = state.page === 'devices' && selectedCount > 0;
  const paused = !state.autoPollOn || heldBySelection;

  button.classList.toggle('paused', paused);

  if (!state.autoPollOn) {
    label.textContent = 'Dijeda';
  } else if (heldBySelection) {
    label.textContent = `Dijeda (${selectedCount} dipilih)`;
  } else {
    label.textContent = 'Auto 15 dtk';
  }
}
