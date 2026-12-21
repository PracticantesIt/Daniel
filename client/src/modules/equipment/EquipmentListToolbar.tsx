import { Download, Printer, RefreshCw, Search } from 'lucide-react';
import type { ReactNode } from 'react';
import type { DeviceType } from '../../shared/types';

const searchPrompts: Record<DeviceType, string> = {
  LAPTOP: 'ID, serie, modelo, usuario o nómina',
  PC: 'ID, serie, modelo, usuario o nómina',
  TELEFONO: 'ID, IMEI, número, modelo, usuario o nómina',
  OTRO: 'ID, modelo, usuario o nómina',
};

/** Filtro de disponibles, búsqueda y acciones de la tabla de equipos. */
export function EquipmentListToolbar({
  type, writer, availableOnly, draft, loading, exportable,
  onAvailableOnly, onDraft, onSearch, onLabelSettings, onExport, onReload, viewMenu,
}: {
  type: DeviceType;
  writer: boolean;
  availableOnly: boolean;
  draft: string;
  loading: boolean;
  exportable: boolean;
  onAvailableOnly: (value: boolean) => void;
  onDraft: (value: string) => void;
  onSearch: () => void;
  onLabelSettings: () => void;
  onExport: () => void;
  onReload: () => void;
  /** Menú para elegir columnas y ajuste de texto. */
  viewMenu?: ReactNode;
}) {
  return (
    <div className="list-toolbar">
      <label className="checkbox-field"><input type="checkbox" checked={availableOnly} onChange={(event) => {
        onAvailableOnly(event.target.checked);
      }} /> Solo disponibles</label>
      <form
        className="search-form"
        onSubmit={(e) => {
          e.preventDefault();
          onSearch();
        }}
      >
        <label className="search-input">
          <Search size={18} />
          <input
            type="search"
            aria-label="Buscar equipos"
            placeholder={searchPrompts[type]}
            title="Los resultados se actualizan mientras escribes"
            value={draft}
            onChange={(e) => onDraft(e.target.value)}
            maxLength={120}
          />
        </label>
        <button className="icon-button" aria-label="Buscar">
          <Search size={17} />
        </button>
      </form>
      {viewMenu}
      {writer && (
        <button
          type="button"
          className="icon-button"
          aria-label="Configurar impresión Zebra"
          title="Configurar impresión Zebra"
          onClick={onLabelSettings}
        >
          <Printer size={17} />
        </button>
      )}
      <button
        className="icon-button"
        aria-label="Exportar página CSV"
        title="Exportar página CSV"
        onClick={onExport}
        disabled={loading || !exportable}
      >
        <Download size={17} />
      </button>
      <button
        className="icon-button"
        aria-label="Recargar equipos"
        onClick={onReload}
        disabled={loading}
      >
        <RefreshCw size={17} />
      </button>
    </div>
  );
}
