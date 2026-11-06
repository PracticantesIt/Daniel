import { useState } from 'react';
import { Archive, BookOpen, Pencil, Plus, RefreshCw, Search } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { Confirmation, EmptyState, PageFooter, RecordDialog, useResource } from '../../shared/RecordsUI';
import {
  articleStateLabels,
  canEdit,
  formatDate,
  parseArticle,
  parseArticlePage,
  parseCategories,
} from '../../shared/records';
import type { Article, ArticleSummary } from '../../shared/records';
import type { EntityId, Session } from '../../shared/types';
import { ArticleEditor } from './ArticleEditor';
import { MarkdownContent } from './MarkdownContent';

function ArticleViewer({
  id,
  editor,
  onClose,
  onEdit,
  onExpired,
}: {
  id: EntityId;
  editor: boolean;
  onClose: () => void;
  onEdit: (article: Article) => void;
  onExpired: () => void;
}) {
  const article = useResource('/knowledge/' + id, parseArticle, onExpired);
  return (
    <RecordDialog
      title={article.data?.title ?? 'Artículo'}
      subtitle={article.data?.category}
      onClose={onClose}
      wide
    >
      <div className="record-body">
        {article.error && (
          <div className="message error" role="alert">
            {article.error}
          </div>
        )}
        {article.loading ? (
          <EmptyState loading />
        ) : (
          article.data && (
            <>
              <div className="article-meta">
                <span
                  className={'status-pill ' + (article.data.state === 'PUBLICADO' ? 'active' : 'inactive')}
                >
                  {articleStateLabels[article.data.state]}
                </span>
                <span>
                  {article.data.author} · {formatDate(article.data.version)}
                </span>
              </div>
              <MarkdownContent content={article.data.content} />
              {editor && (
                <div className="detail-actions">
                  <button
                    className="primary-button compact-button"
                    onClick={() => {
                      if (article.data) onEdit(article.data);
                    }}
                  >
                    <Pencil size={16} />
                    Editar artículo
                  </button>
                </div>
              )}
            </>
          )
        )}
      </div>
    </RecordDialog>
  );
}
export function KnowledgeArticlesPage({ session, onExpired }: { session: Session; onExpired: () => void }) {
  const editor = canEdit(session.user.roles);
  const [query, setQuery] = useState('');
  const [draft, setDraft] = useState('');
  const [state, setState] = useState(editor ? 'all' : 'PUBLICADO');
  const [categoryId, setCategoryId] = useState('all');
  const [page, setPage] = useState(1);
  const [editing, setEditing] = useState<{ article: Article | null } | null>(null);
  const [view, setView] = useState<EntityId | null>(null);
  const [archiving, setArchiving] = useState<ArticleSummary | null>(null);
  const [notice, setNotice] = useState('');
  const [loadingArticle, setLoadingArticle] = useState(false);
  const [actionError, setActionError] = useState('');
  const list = useResource(
    '/knowledge?' + new URLSearchParams({ q: query, state, categoryId, page: String(page) }),
    parseArticlePage,
    onExpired,
  );
  const categories = useResource('/knowledge/categories', parseCategories, onExpired);
  async function edit(id: EntityId) {
    setLoadingArticle(true);
    setActionError('');
    try {
      setEditing({ article: parseArticle(await api('/knowledge/' + id)) });
    } catch (e: unknown) {
      if (e instanceof ApiError && e.status === 401) onExpired();
      else setActionError(e instanceof Error ? e.message : 'No se pudo abrir el artículo.');
    } finally {
      setLoadingArticle(false);
    }
  }
  return (
    <section className="module-page">
      <header className="module-heading">
        <div>
          <p className="eyebrow">DOCUMENTACIÓN DEL EQUIPO</p>
          <h2>Artículos y guías</h2>
          <p>Soluciones, guías y procedimientos para resolver incidencias.</p>
        </div>
        {editor && (
          <button
            className="primary-button action-button"
            disabled={categories.loading || !categories.data}
            onClick={() => {
              setNotice('');
              setEditing({ article: null });
            }}
          >
            <Plus size={17} />
            Nuevo artículo
          </button>
        )}
      </header>
      {notice && (
        <div className="message success" role="status">
          {notice}
        </div>
      )}
      {(actionError || categories.error) && (
        <div className="message error" role="alert">
          {actionError || categories.error}
        </div>
      )}
      <div className="data-panel">
        <div className="list-toolbar">
          <form
            className="search-form"
            onSubmit={(e) => {
              e.preventDefault();
              setQuery(draft.trim());
              setPage(1);
            }}
          >
            <label className="search-input">
              <Search size={18} />
              <input
                aria-label="Buscar artículos"
                placeholder="Busca una solución o procedimiento"
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                maxLength={120}
              />
            </label>
            <button className="icon-button" aria-label="Buscar">
              <Search size={17} />
            </button>
          </form>
          <label className="state-filter">
            Categoría
            <select
              value={categoryId}
              onChange={(e) => {
                setCategoryId(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Todas</option>
              {categories.data?.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </label>
          {editor && (
            <label className="state-filter">
              Estado
              <select
                value={state}
                onChange={(e) => {
                  setState(e.target.value);
                  setPage(1);
                }}
              >
                <option value="all">Todos</option>
                {Object.entries(articleStateLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
          )}
          <button
            className="icon-button"
            aria-label="Recargar artículos"
            disabled={list.loading}
            onClick={() => {
              list.reload();
              categories.reload();
            }}
          >
            <RefreshCw size={17} />
          </button>
        </div>
        {list.error && (
          <div className="message error table-error" role="alert">
            {list.error}
          </div>
        )}
        {list.loading || !list.data?.items.length ? (
          <EmptyState
            loading={list.loading}
            title="No hay artículos para estos filtros"
            hint={
              editor
                ? 'Crea una guía o prueba otra búsqueda.'
                : 'Los artículos publicados estarán disponibles aquí.'
            }
          />
        ) : (
          <div className="article-grid">
            {list.data.items.map((article) => (
              <article className="article-card" key={article.id}>
                <div className="article-card-heading">
                  <span className="user-icon">
                    <BookOpen size={19} />
                  </span>
                  <span className={'status-pill ' + (article.state === 'PUBLICADO' ? 'active' : 'inactive')}>
                    {articleStateLabels[article.state]}
                  </span>
                </div>
                <span className="article-category">{article.category}</span>
                <button className="article-title" onClick={() => setView(article.id)}>
                  {article.title}
                </button>
                <p>
                  {article.excerpt}
                  {article.excerpt.length >= 220 ? '…' : ''}
                </p>
                <footer>
                  <span>{formatDate(article.version)}</span>
                  {editor && (
                    <div className="row-actions">
                      <button
                        className="icon-button"
                        disabled={loadingArticle}
                        aria-label={'Editar ' + article.title}
                        onClick={() => void edit(article.id)}
                      >
                        <Pencil size={15} />
                      </button>
                      {article.state !== 'ARCHIVADO' && (
                        <button
                          className="icon-button"
                          aria-label={'Archivar ' + article.title}
                          onClick={() => setArchiving(article)}
                        >
                          <Archive size={15} />
                        </button>
                      )}
                    </div>
                  )}
                </footer>
              </article>
            ))}
          </div>
        )}
        <PageFooter
          total={list.data?.total ?? 0}
          page={page}
          pageSize={20}
          loading={list.loading}
          onPage={setPage}
        />
      </div>
      {view && (
        <ArticleViewer
          id={view}
          editor={editor}
          onClose={() => setView(null)}
          onExpired={onExpired}
          onEdit={(article) => {
            setView(null);
            setEditing({ article });
          }}
        />
      )}
      {editing && categories.data && (
        <ArticleEditor
          article={editing.article}
          categories={categories.data}
          session={session}
          onClose={() => setEditing(null)}
          onExpired={onExpired}
          onSaved={() => {
            setEditing(null);
            setPage(1);
            setNotice('Artículo guardado correctamente.');
            list.reload();
            categories.reload();
          }}
        />
      )}
      {archiving && (
        <Confirmation
          title="Archivar artículo"
          description={
            '“' +
            archiving.title +
            '” dejará de estar visible para los lectores. Su contenido y su histórico se conservan.'
          }
          action="Archivar"
          onClose={() => setArchiving(null)}
          onExpired={onExpired}
          onConfirm={async () => {
            await api('/knowledge/' + archiving.id + '/archive', {
              method: 'POST',
              body: { version: archiving.version },
              csrf: session.csrfToken,
            });
            setPage(1);
            setNotice('Artículo archivado.');
            list.reload();
          }}
        />
      )}
    </section>
  );
}
