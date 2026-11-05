import { useState } from 'react';
import type { FormEvent } from 'react';
import { Plus, X } from 'lucide-react';
import { api, ApiError } from '../../shared/api';
import { RecordDialog } from '../../shared/RecordsUI';
import { articleStateLabels, parseArticle, parseCategory } from '../../shared/records';
import type { Article, ArticleState, KnowledgeCategory } from '../../shared/records';
import { errorMessage } from '../../shared/types';
import type { Session } from '../../shared/types';
import { MarkdownContent } from './MarkdownContent';

export function ArticleEditor({
  article,
  categories,
  session,
  onClose,
  onExpired,
  onSaved,
}: {
  article: Article | null;
  categories: KnowledgeCategory[];
  session: Session;
  onClose: () => void;
  onExpired: () => void;
  onSaved: (article: Article) => void;
}) {
  const [title, setTitle] = useState(article?.title ?? '');
  const [content, setContent] = useState(article?.content ?? '');
  const [state, setState] = useState<ArticleState>(article?.state ?? 'BORRADOR');
  const [categoryId, setCategoryId] = useState<string>(
    article?.categoryId ?? categories.find((c) => c.name === 'General')?.id ?? '',
  );
  const [newCategory, setNewCategory] = useState(false);
  const [categoryName, setCategoryName] = useState('');
  const [preview, setPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      let selectedCategory = categoryId || null;
      if (newCategory)
        selectedCategory = parseCategory(
          await api('/knowledge/categories', {
            method: 'POST',
            body: { name: categoryName.trim() },
            csrf: session.csrfToken,
          }),
        ).id;
      const result = parseArticle(
        await api('/knowledge' + (article ? '/' + article.id : ''), {
          method: article ? 'PATCH' : 'POST',
          body: {
            title: title.trim(),
            content: content.trim(),
            state,
            categoryId: selectedCategory,
            version: article?.version ?? null,
          },
          csrf: session.csrfToken,
        }),
      );
      onSaved(result);
    } catch (failure: unknown) {
      if (failure instanceof ApiError && failure.status === 401) onExpired();
      else setError(errorMessage(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <RecordDialog
      title={article ? 'Editar artículo' : 'Nuevo artículo'}
      subtitle="Documenta soluciones y procedimientos para el equipo."
      onClose={onClose}
      busy={busy}
      wide
    >
      <form onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="field">
            <label htmlFor="article-title">Título</label>
            <input
              className="form-input"
              id="article-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={200}
            />
          </div>
          <div className="form-grid">
            <div className="field">
              <div className="field-label-action">
                <label htmlFor="article-category">Categoría</label>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setNewCategory((value) => !value)}
                >
                  {newCategory ? <X size={14} /> : <Plus size={14} />}
                  {newCategory ? 'Cancelar nueva' : 'Nueva categoría'}
                </button>
              </div>
              {newCategory ? (
                <input
                  className="form-input"
                  id="article-category"
                  value={categoryName}
                  onChange={(e) => setCategoryName(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Nombre de la nueva categoría"
                />
              ) : (
                <select
                  className="form-input"
                  id="article-category"
                  value={categoryId}
                  onChange={(e) => setCategoryId(e.target.value)}
                >
                  <option value="">General</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <div className="field">
              <label htmlFor="article-state">Estado</label>
              <select
                className="form-input"
                id="article-state"
                value={state}
                onChange={(e) => {
                  const value = e.target.value;
                  if (value === 'BORRADOR' || value === 'PUBLICADO' || value === 'ARCHIVADO') setState(value);
                }}
              >
                {Object.entries(articleStateLabels).map(([key, label]) => (
                  <option key={key} value={key}>
                    {label}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <div className="editor-tabs">
            <button type="button" className={!preview ? 'selected' : ''} onClick={() => setPreview(false)}>
              Escribir
            </button>
            <button type="button" className={preview ? 'selected' : ''} onClick={() => setPreview(true)}>
              Vista previa
            </button>
            <span>{content.length.toLocaleString('es-MX')} / 20,000</span>
          </div>
          {preview ? (
            <div className="markdown-preview">
              <MarkdownContent content={content || '*Tu artículo aparecerá aquí.*'} />
            </div>
          ) : (
            <div className="field">
              <label className="sr-only" htmlFor="article-content">
                Contenido
              </label>
              <textarea
                className="form-input article-textarea"
                id="article-content"
                value={content}
                onChange={(e) => setContent(e.target.value)}
                required
                maxLength={20000}
                rows={14}
                placeholder={'## Descripción\n\nExplica el problema y los pasos para resolverlo.'}
              />
            </div>
          )}
          <p className="field-hint">
            Admite títulos, listas, enlaces, tablas y bloques de código con Markdown. Los lectores solo ven
            artículos publicados.
          </p>
        </fieldset>
        {error && (
          <div className="message error" role="alert">
            {error}
          </div>
        )}
        <div className="dialog-actions">
          <button className="secondary-button" type="button" disabled={busy} onClick={onClose}>
            Cancelar
          </button>
          <button className="primary-button" disabled={busy}>
            {busy ? 'Guardando…' : 'Guardar artículo'}
          </button>
        </div>
      </form>
    </RecordDialog>
  );
}
