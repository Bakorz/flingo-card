import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { FlashcardForm } from '../components/FlashcardForm';
import { PageHeading } from '../components/PageHeading';
import { ApiError, cardNotFound, getFlashcard, updateFlashcard } from '../services/api';
import type { Flashcard, FlashcardDraft } from '../types/flashcard';

type EditorState = { kind: 'loading' | 'missing' | 'failed' } | { kind: 'loaded'; card: Flashcard };

function toDraft(card: Flashcard): FlashcardDraft {
  return {
    term: card.term,
    pronunciation: card.pronunciation,
    meaning: card.meaning,
    exampleSentence: card.exampleSentence ?? '',
    exampleSentencePinyin: card.exampleSentencePinyin ?? '',
    sentenceTranslation: card.sentenceTranslation ?? '',
    notes: card.notes ?? '',
  };
}

export function EditFlashcardPage() {
  const { id = '' } = useParams();
  return <Editor key={id} id={id} />;
}

function Editor({ id }: { id: string }) {
  const navigate = useNavigate();
  const numericId = /^\d+$/.test(id);
  const [state, setState] = useState<EditorState>({ kind: numericId ? 'loading' : 'missing' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!numericId) return;
    const controller = new AbortController();
    getFlashcard(id, controller.signal).then(
      (card) => { if (!controller.signal.aborted) setState({ kind: 'loaded', card }); },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setState({ kind: error instanceof ApiError && error.status === 404 ? 'missing' : 'failed' });
        }
      },
    );
    return () => controller.abort();
  }, [id, numericId, attempt]);

  return (
    <section className="app-shell page page-narrow">
      <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
      <PageHeading title="Edit flashcard" />
      {state.kind === 'loading' && <p className="quiet-panel page-panel">Loading flashcard…</p>}
      {state.kind === 'missing' && <p role="alert" className="notice notice-error page-panel">{cardNotFound}</p>}
      {state.kind === 'failed' && (
        <div className="quiet-panel page-panel">
          <p role="alert">We couldn't load this flashcard.</p>
          <button type="button" className="btn btn-outline-primary action" onClick={() => {
            setState({ kind: 'loading' });
            setAttempt((value) => value + 1);
          }}>Try again</button>
        </div>
      )}
      {state.kind === 'loaded' && (
        <FlashcardForm
          initialDraft={toDraft(state.card)}
          saveLabel="Save changes"
          onSave={(draft) => updateFlashcard(id, draft)}
          onSuccess={() => void navigate('/flashcards', { replace: true, state: { flashcardNotice: 'updated' } })}
        />
      )}
    </section>
  );
}
