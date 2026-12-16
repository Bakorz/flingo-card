import { useEffect, useId, useRef } from 'react';
import { Link } from 'react-router-dom';
import { FlashcardDetails, hasFlashcardDetails } from './FlashcardDetails';
import type { Flashcard } from '../types/flashcard';

export type DeleteConfirmation = {
  id: number;
  phase: 'ready' | 'pending' | 'retry' | 'reload';
  message?: string;
};

type Props = {
  card: Flashcard;
  confirmation?: DeleteConfirmation;
  deletePending: boolean;
  onRequest: () => void;
  onCancel: () => void;
  onConfirm: () => void;
  onReload: () => void;
};

export function FlashcardItem({ card, confirmation, deletePending, onRequest, onCancel, onConfirm, onReload }: Props) {
  const { id, term, pronunciation, meaning } = card;
  const confirmationId = useId();
  const cancelButton = useRef<HTMLButtonElement>(null);
  const deleteButton = useRef<HTMLButtonElement>(null);
  const reloadButton = useRef<HTMLButtonElement>(null);
  const confirming = Boolean(confirmation);
  const pending = confirmation?.phase === 'pending';
  const needsReload = confirmation?.phase === 'reload';

  useEffect(() => {
    if (confirming) cancelButton.current?.focus();
  }, [confirming]);

  useEffect(() => {
    if (needsReload) reloadButton.current?.focus();
  }, [needsReload]);

  function cancel() {
    if (pending) return;
    deleteButton.current?.focus();
    onCancel();
  }

  useEffect(() => {
    if (!confirming || pending) return;
    function handleEscape(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      event.preventDefault();
      deleteButton.current?.focus();
      onCancel();
    }
    document.addEventListener('keydown', handleEscape);
    return () => document.removeEventListener('keydown', handleEscape);
  }, [confirming, pending, onCancel]);

  return (
    <li className="card vocabulary-card">
      <h2 id={`${confirmationId}-term`} lang="zh-Hans">{term}</h2>
      <p className="pronunciation" lang="zh-Latn-pinyin">{pronunciation}</p>
      <p className="meaning">{meaning}</p>
      {hasFlashcardDetails(card) && (
        <details className="card-disclosure">
          <summary>Details<span className="visually-hidden"> for <span lang="zh-Hans">{term}</span></span></summary>
          <FlashcardDetails card={card} />
        </details>
      )}
      <div className="card-actions">
        <Link
          id={`${confirmationId}-edit`} className="card-edit action" to={`/flashcards/${id}/edit`}
          aria-labelledby={`${confirmationId}-edit ${confirmationId}-term`}
        >Edit</Link>
        <button
          id={`${confirmationId}-delete`} type="button" className="card-delete action" ref={deleteButton} onClick={onRequest}
          disabled={deletePending && !confirming} aria-expanded={confirming} aria-controls={confirmationId}
          aria-labelledby={`${confirmationId}-delete ${confirmationId}-term`}
        >Delete</button>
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
                type="button" className="btn btn-outline-primary action" ref={cancelButton}
                aria-disabled={pending || undefined} onClick={cancel}
              >Cancel</button>
              {needsReload ? (
                <button type="button" className="btn btn-outline-primary action" ref={reloadButton} onClick={onReload}>
                  Reload collection
                </button>
              ) : (
                <button
                  type="button" className="btn btn-danger action" aria-disabled={pending || undefined}
                  onClick={onConfirm}
                >{pending ? 'Deleting…' : 'Delete flashcard'}</button>
              )}
            </div>
          </div>
        )}
      </div>
    </li>
  );
}
