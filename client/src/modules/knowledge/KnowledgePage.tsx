import { lazy, Suspense, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { useResource } from '../../shared/RecordsUI';
import { parseCatalogs } from '../../shared/types';
import type { CatalogModel, CatalogOption, Catalogs, Session } from '../../shared/types';
import { KnowledgeOptionPanel } from './KnowledgeOptionPanel';
import { KnowledgeModelPanel } from './KnowledgeModelPanel';

const Articles = lazy(() =>
  import('./KnowledgeArticlesPage').then((module) => ({ default: module.KnowledgeArticlesPage })),
);

export function KnowledgeCatalogWorkspace({
  catalogs,
  loading = false,
  session,
  onExpired,
  onOptionSaved,
  onModelSaved,
}: {
  catalogs: Catalogs | null;
  loading?: boolean;
  session: Session;
  onExpired: () => void;
  onOptionSaved: (kind: 'areas' | 'locations', option: CatalogOption) => void;
  onModelSaved: (model: CatalogModel) => void;
}) {
  return (
    <div className="knowledge-catalog-grid">
      <KnowledgeOptionPanel
        kind="areas"
        options={catalogs?.areas ?? []}
        disabled={!catalogs}
        loading={loading}
        session={session}
        onExpired={onExpired}
        onSaved={(option) => onOptionSaved('areas', option)}
      />
      <KnowledgeModelPanel
        models={catalogs?.models ?? []}
        disabled={!catalogs}
        brands={catalogs?.brands ?? []}
        loading={loading}
        session={session}
        onExpired={onExpired}
        onSaved={onModelSaved}
      />
      <KnowledgeOptionPanel
        kind="locations"
        options={catalogs?.locations ?? []}
        disabled={!catalogs}
        loading={loading}
        session={session}
        onExpired={onExpired}
        onSaved={(option) => onOptionSaved('locations', option)}
      />
    </div>
  );
}
function KnowledgeCatalogs({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const catalogs = useResource('/catalogs', parseCatalogs, onExpired);
  return (
    <>
      <div className="knowledge-catalog-toolbar">
        <p>Selecciona una fila para cargar sus datos y después utiliza Actualizar o Eliminar.</p>
        <button
          type="button"
          className="secondary-button compact-button"
          disabled={catalogs.loading}
          onClick={catalogs.reload}
        >
          <RefreshCw size={15} /> Recargar catálogos
        </button>
      </div>
      {catalogs.error && (
        <div className="message error" role="alert">
          {catalogs.error}
        </div>
      )}
      <KnowledgeCatalogWorkspace
        catalogs={catalogs.data}
        loading={catalogs.loading}
        session={session}
        onExpired={onExpired}
        onOptionSaved={(kind, option) =>
          catalogs.setData((current) =>
            current
              ? { ...current, [kind]: [...current[kind].filter((item) => item.id !== option.id), option] }
              : current,
          )
        }
        onModelSaved={(model) =>
          catalogs.setData((current) =>
            current
              ? { ...current, models: [...current.models.filter((item) => item.id !== model.id), model] }
              : current,
          )
        }
      />
    </>
  );
}
export function KnowledgePage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const [articles, setArticles] = useState(false);
  return (
    <section className="module-page knowledge-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">INFORMACIÓN DEL INVENTARIO</p>
          <h1>Base de conocimiento</h1>
          <p>Administra las áreas, los modelos y los lugares de tus equipos.</p>
        </div>
      </header>
      <div className="knowledge-view-switch" role="group" aria-label="Contenido de la base de conocimiento">
        <button
          type="button"
          className={!articles ? 'selected' : ''}
          aria-pressed={!articles}
          onClick={() => setArticles(false)}
        >
          Áreas, modelos y lugares
        </button>
        <button
          type="button"
          className={articles ? 'selected' : ''}
          aria-pressed={articles}
          onClick={() => setArticles(true)}
        >
          Artículos y guías
        </button>
      </div>
      {articles ? (
        <div className="knowledge-articles">
          <Suspense fallback={<p role="status">Cargando artículos…</p>}>
            <Articles session={session} onExpired={onExpired} />
          </Suspense>
        </div>
      ) : (
        <KnowledgeCatalogs session={session} onExpired={onExpired} />
      )}
    </section>
  );
}
