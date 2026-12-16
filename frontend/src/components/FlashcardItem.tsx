import { useEffect, useId, useRef, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { FlashcardDetails, hasFlashcardDetails } from './FlashcardDetails';
import type { Flashcard } from '../types/flashcard';
import type { Category, Deck, Folder } from '../types/organization';
import { formatDeckQualifiedName, formatGroupDisplayName } from '../utils/organization';

export type DeleteConfirmation = {
  id: number;
  phase: 'ready' | 'pending' | 'reload';
  message?: string;
};

export type CardOrganizePanel = {
  id: number;
  deckId: number | null;
  categoryIds: number[];
  phase: 'ready' | 'pending' | 'reload';
  message?: string;
};

type Props = {
  card: Flashcard;
  confirmation?: DeleteConfirmation;
  organize?: CardOrganizePanel;
  panelPending: boolean;
  organizationLoaded: boolean;
  savedDeckLabel?: string;
  savedCategoryNames: readonly string[];
  decks: readonly Deck[];
  foldersById: ReadonlyMap<number, Folder>;
  categories: readonly Category[];
  organizeButtonRef?: (element: HTMLButtonElement | null) => void;
  onRequestDelete: () => void;
  onCancelDelete: () => void;
  onConfirmDelete: () => void;
  onRequestOrganize: () => void;
  onChangeOrganizeDeck: (deckId: number | null) => void;
  onToggleOrganizeCategory: (categoryId: number) => void;
  onCancelOrganize: () => void;
  onSaveOrganize: () => void;
  onReload: () => void;
};

export function FlashcardItem({
  card,
  confirmation,
  organize,
  panelPending,
  organizationLoaded,
  savedDeckLabel,
  savedCategoryNames,
  decks,
  foldersById,
  categories,
  organizeButtonRef,
  onRequestDelete,
  onCancelDelete,
  onConfirmDelete,
  onRequestOrganize,
  onChangeOrganizeDeck,
  onToggleOrganizeCategory,
  onCancelOrganize,
  onSaveOrganize,
  onReload,
}: Props) {
  const { id, term, pronunciation, meaning } = card;
  const baseId = useId();
  const confirmationId = `${baseId}-delete-panel`;
  const organizePanelId = `${baseId}-organize-panel`;

  const cancelDeleteButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const reloadDeleteButton = useRef<HTMLButtonElement>(null);

  const organizeButton = useRef<HTMLButtonElement>(null);
  const deckSelectRef = useRef<HTMLSelectElement>(null);
  const reloadOrganizeButton = useRef<HTMLButtonElement>(null);

  const confirming = Boolean(confirmation);
  const deletePending = confirmation?.phase === 'pending';
  const deleteNeedsReload = confirmation?.phase === 'reload';

  const organizing = Boolean(organize);
  const organizePending = organize?.phase === 'pending';
  const organizeNeedsReload = organize?.phase === 'reload';

  useEffect(() => {
    if (confirming) cancelDeleteButton.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (deleteNeedsReload) reloadDeleteButton.current?.focus();
  }, [deleteNeedsReload]);

  useEffect(() => {
    if (organizing && !organizeNeedsReload) {
      deckSelectRef.current?.focus();
    }
  }, [organizing, organizeNeedsReload]);

  useEffect(() => {
    if (organizeNeedsReload) reloadOrganizeButton.current?.focus();
  }, [organizeNeedsReload]);

  function cancelDelete() {
    if (deletePending) return;
    deleteButton.current?.focus();
    onCancelDelete();
  }

  function cancelOrganize() {
    if (organizePending) return;
    organizeButton.current?.focus();
    onCancelOrganize();
  }

  useEffect(() => {
    if (!confirming || deletePending) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      deleteButton.current?.focus();
      onCancelDelete();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [confirming, deletePending, onCancelDelete]);

  useEffect(() => {
    if (!organizing || organizePending) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      organizeButton.current?.focus();
      onCancelOrganize();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [organizing, organizePending, onCancelOrganize]);

  function submitOrganize(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSaveOrganize();
  }

  const hasSavedGroups = Boolean(savedDeckLabel) || savedCategoryNames.length > 0;

  return (
    <li className="card vocabulary-card">
      <h2 id={`${baseId}-term`} lang="zh-Hans">{term}</h2>
      <p className="pronunciation" lang="zh-Latn-pinyin">{pronunciation}</p>
      <p className="meaning">{meaning}</p>
      {hasSavedGroups && (
        <div className="card-organization">
          {savedDeckLabel && <span className="card-group-tag group-name">{`Deck: ${savedDeckLabel}`}</span>}
          {savedCategoryNames.map((name, index) => (
            <span key={`${index}-${name}`} className="card-group-tag group-name">{name}</span>
          ))}
        </div>
      )}
      {hasFlashcardDetails(card) && (
        <details className="card-disclosure">
          <summary>Details<span className="visually-hidden"> for <span lang="zh-Hans">{term}</span></span></summary>
          <FlashcardDetails card={card} />
        </details>
      )}
      <div className="card-actions">
        <Link
          id={`${baseId}-edit`} className="card-edit action" to={`/flashcards/${id}/edit`}
          aria-labelledby={`${baseId}-edit ${baseId}-term`}
        >Edit</Link>
        {organizationLoaded && (
          <button
            id={`${baseId}-organize`}
            ref={(el) => {
              organizeButton.current = el;
              organizeButtonRef?.(el);
            }}
            type="button"
            className="card-organize action"
            disabled={panelPending && !organizing}
            aria-expanded={organizing}
            aria-controls={organizePanelId}
            aria-labelledby={`${baseId}-organize ${baseId}-term`}
            onClick={onRequestOrganize}
          >Organize</button>
        )}
        <button
          id={`${baseId}-delete`} type="button" className="card-delete action" ref={deleteButton} onClick={onRequestDelete}
          disabled={panelPending && !confirming} aria-expanded={confirming} aria-controls={confirmationId}
          aria-labelledby={`${baseId}-delete ${baseId}-term`}
        >Delete</button>
      </div>

      <div id={organizePanelId} hidden={!organizing}>
        {organize && (
          <form className="organize-panel" method="post" noValidate aria-labelledby={`${organizePanelId}-title`} onSubmit={submitOrganize}>
            <h3 id={`${organizePanelId}-title`}>Organize <span lang="zh-Hans">{term}</span></h3>
            <div className="field">
              <label htmlFor={`${organizePanelId}-deck`} className="form-label">Deck</label>
              <select
                ref={deckSelectRef}
                id={`${organizePanelId}-deck`}
                name="deckId"
                className="form-select"
                value={organize.deckId === null ? '' : String(organize.deckId)}
                disabled={organize.phase !== 'ready'}
                onChange={(event) => onChangeOrganizeDeck(event.target.value ? Number(event.target.value) : null)}
              >
                <option value="">Unfiled</option>
                {decks.map((deck) => (
                  <option key={deck.id} value={String(deck.id)}>{formatDeckQualifiedName(deck, foldersById)}</option>
                ))}
              </select>
            </div>
            <fieldset className="organize-fieldset">
              <legend>Categories</legend>
              {categories.length === 0 ? (
                <p className="organize-empty">No categories yet.</p>
              ) : (
                categories.map((category) => {
                  const checkboxId = `${organizePanelId}-cat-${category.id}`;
                  const checked = organize.categoryIds.includes(category.id);
                  return (
                    <div key={category.id} className="organize-checkbox-row">
                      <input
                        id={checkboxId}
                        type="checkbox"
                        checked={checked}
                        disabled={organize.phase !== 'ready'}
                        onChange={() => onToggleOrganizeCategory(category.id)}
                      />
                      <label htmlFor={checkboxId} className="group-name">{formatGroupDisplayName('category', category)}</label>
                    </div>
                  );
                })
              )}
            </fieldset>
            {organize.message && <p className="delete-error" role="alert">{organize.message}</p>}
            <div className="confirmation-actions">
              <button
                type="button"
                className="btn btn-outline-primary action"
                aria-disabled={organizePending || undefined}
                onClick={cancelOrganize}
              >Cancel</button>
              {organizeNeedsReload ? (
                <button
                  ref={reloadOrganizeButton}
                  type="button"
                  className="btn btn-outline-primary action"
                  onClick={onReload}
                >Refresh collection</button>
              ) : (
                <button
                  type="submit"
                  className="btn btn-primary action"
                  aria-disabled={organizePending || undefined}
                >{organizePending ? 'Saving…' : 'Save organization'}</button>
              )}
            </div>
          </form>
        )}
      </div>

      <div id={confirmationId} hidden={!confirming}>
        {confirmation && (
          <div className="delete-confirmation" role="group" aria-labelledby={`${confirmationId}-title`}>
            <h3 id={`${confirmationId}-title`}>Delete <span lang="zh-Hans">{term}</span>?</h3>
            <p><span lang="zh-Latn-pinyin">{pronunciation}</span> · {meaning}</p>
            <p>This can't be undone.</p>
            {confirmation.message && <p className="delete-error" role="alert">{confirmation.message}</p>}
            <div className="confirmation-actions">
              <button
                type="button" className="btn btn-outline-primary action" ref={cancelDeleteButton}
                aria-disabled={deletePending || undefined} onClick={cancelDelete}
              >Cancel</button>
              {deleteNeedsReload ? (
                <button type="button" className="btn btn-outline-primary action" ref={reloadDeleteButton} onClick={onReload}>
                  Reload collection
                </button>
              ) : (
                <button
                  type="button" className="btn btn-danger action" aria-disabled={deletePending || undefined}
                  onClick={onConfirmDelete}
                >{deletePending ? 'Deleting…' : 'Delete flashcard'}</button>
              )}
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
