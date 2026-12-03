import { inventoryBase, selectInventoryBase } from './inventoryDatabase';

export function DatabaseSelector() {
  return <label className="database-selector">
    <span>Conectar a:</span>
    <select className="form-input" aria-label="Base de datos activa" value={inventoryBase}
      onChange={(event) => selectInventoryBase(event.target.value)}>
      <option value="vieja">Base vieja</option>
      <option value="nueva">Base nueva</option>
    </select>
  </label>;
}
