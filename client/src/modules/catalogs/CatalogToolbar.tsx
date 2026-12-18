import { Download, RefreshCw, Search } from 'lucide-react';
import type { DeviceType } from '../../shared/types';
import { labels, typeLabels } from './catalogLabels';
import type { CatalogKey } from './catalogLabels';

/** Búsqueda, filtro por tipo y acciones de la tabla de catálogos. */
export function CatalogToolbar({ tab, query, type, loading, total, onQuery, onType, onExport, onReload }: {
  tab: CatalogKey;
  query: string;
  type: DeviceType | 'all';
  loading: boolean;
  total: number;
  onQuery: (value: string) => void;
  onType: (value: DeviceType | 'all') => void;
  onExport: () => void;
  onReload: () => void;
}) {
  return (
    <div className="list-toolbar">
      <label className="search-input">
        <Search size={18} />
        <input
          aria-label={'Buscar ' + labels[tab].toLowerCase()}
          placeholder={'Buscar ' + labels[tab].toLowerCase()}
          value={query}
          maxLength={120}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>
      {tab === 'models' && (
        <label className="state-filter">
          Tipo
          <select
            value={type}
            onChange={(e) => {
              const value = e.target.value;
              if (
                value === 'all' ||
                value === 'LAPTOP' ||
                value === 'PC' ||
                value === 'TELEFONO' ||
                value === 'OTRO'
              ) {
                onType(value);
              }
            }}
          >
            <option value="all">Todos</option>
            {(Object.keys(typeLabels) as DeviceType[]).map((key) => (
              <option key={key} value={key}>
                {typeLabels[key]}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        className="icon-button"
        aria-label="Exportar página CSV"
        onClick={onExport}
        disabled={loading || total === 0}
      >
        <Download size={17} />
      </button>
      <button
        className="icon-button"
        aria-label="Recargar catálogos"
        onClick={onReload}
        disabled={loading}
      >
        <RefreshCw size={17} />
      </button>
    </div>
  );
}
