import { inventoryBase, selectInventoryBase } from './inventoryDatabase';

/**
 * Interruptor de base. Cada base tiene su color (ámbar en Base vieja, verde en Base nueva)
 * y la misma franja de color aparece en la cabecera, para saber siempre en cuál se trabaja.
 */
export function DatabaseSelector() {
  return <div className="base-switch" role="group" aria-label="Base de datos activa" data-base={inventoryBase}>
    <span className="base-switch-thumb" aria-hidden="true" />
    <button type="button" aria-pressed={inventoryBase === 'vieja'} onClick={() => selectInventoryBase('vieja')}>
      <span className="base-word">Base </span>vieja
    </button>
    <button type="button" aria-pressed={inventoryBase === 'nueva'} onClick={() => selectInventoryBase('nueva')}>
      <span className="base-word">Base </span>nueva
    </button>
  </div>;
}
