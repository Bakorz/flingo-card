import { useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeading } from '../components/PageHeading';
import { FlashcardItem, type DeleteConfirmation } from '../components/FlashcardItem';
import { ApiError, UnconfirmedWriteError, cardNotFound, deleteFlashcard, getAiStatus, listFlashcards } from '../services/api';
import type { FlashcardList } from '../types/flashcard';

type CollectionState = { kind: 'loading' } | { kind: 'failed'; query: string }
  | { kind: 'loaded'; query: string; data: FlashcardList };

const notices = { added: 'Flashcard added.', updated: 'Changes saved.', deleted: 'Flashcard deleted.' };

function initialNotice(state: unknown): string {
  if (!state || typeof state !== 'object') return '';
  const record = state as { flashcardNotice?: unknown; addedCount?: unknown };
  if (record.flashcardNotice === 'added') return notices.added;
  if (record.flashcardNotice === 'updated') return notices.updated;
  if (
    record.flashcardNotice === 'batchAdded'
    && typeof record.addedCount === 'number'
    && Number.isInteger(record.addedCount)
    && record.addedCount > 0
  ) {
    return record.addedCount === 1 ? '1 flashcard added.' : `${record.addedCount} flashcards added.`;
  }
  return '';
}

export function CollectionPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  const [draft, setDraft] = useState({ query, value: query });
  const searchInput = useRef<HTMLInputElement>(null);
  const saved = location.state?.flashcardNotice as unknown;
  const [notice, setNotice] = useState(() => initialNotice(location.state));
  const [attempt, setAttempt] = useState(0);
  const [collection, setCollection] = useState<CollectionState>({ kind: 'loading' });
  const [aiEnabled, setAiEnabled] = useState(false);
  const [confirmation, setConfirmation] = useState<DeleteConfirmation>();
  const deleteInFlight = useRef(false);
  const reloadRequired = useRef(new Map<number, string>());
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (saved) void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [saved, navigate, location.pathname, location.search]);

  useEffect(() => {
    const controller = new AbortController();
    listFlashcards(controller.signal, query).then(
      (data) => {
        if (!controller.signal.aborted) {
          reloadRequired.current.clear();
          setCollection({ kind: 'loaded', query, data });
        }
      },
      () => { if (!controller.signal.aborted) setCollection({ kind: 'failed', query }); },
    );
    return () => controller.abort();
  }, [attempt, query]);

  useEffect(() => {
    const controller = new AbortController();
    getAiStatus(controller.signal).then(
      (status) => { if (!controller.signal.aborted) setAiEnabled(status.enabled === true); },
      () => { if (!controller.signal.aborted) setAiEnabled(false); },
    );
    return () => controller.abort();
  }, []);

  // Reset the editable draft for deep links and Back/Forward, without remounting the input.
  if (draft.query !== query) {
    setDraft({ query, value: query });
    if (confirmation?.phase !== 'pending') setConfirmation(undefined);
  }

  function submitSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (deleteInFlight.current) return;
    const next = draft.value.trim();
    setDraft({ query, value: next });
    setConfirmation(undefined);
    setNotice('');
    if (!next && !location.search) return;
    const nextParams = new URLSearchParams();
    if (next) nextParams.set('q', next);
    if (nextParams.toString() !== params.toString() || (!next && location.search)) setParams(nextParams);
  }

  function clearSearch(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (deleteInFlight.current) {
      event.preventDefault();
      return;
    }
    setConfirmation(undefined);
    setNotice('');
    searchInput.current?.focus();
  }

  function reload() {
    setConfirmation(undefined);
    setCollection({ kind: 'loading' });
    setAttempt((current) => current + 1);
  }

  function openConfirmation(id: number) {
    if (deleteInFlight.current || confirmation?.id === id) return;
    const message = reloadRequired.current.get(id);
    setConfirmation(message ? { id, phase: 'reload', message } : { id, phase: 'ready' });
    setNotice('');
  }

  async function confirmDeletion(id: number) {
    if (deleteInFlight.current || confirmation?.id !== id || reloadRequired.current.has(id)) return;
    deleteInFlight.current = true;
    setConfirmation({ id, phase: 'pending' });
    try {
      await deleteFlashcard(id);
      if (!mounted.current) return;
      setNotice(notices.deleted);
      reload();
      void navigate('/flashcards', { replace: true });
    } catch (error) {
      if (!mounted.current) return;
      const message = error instanceof ApiError && error.status === 404 ? cardNotFound
        : error instanceof UnconfirmedWriteError ? "We couldn't confirm the deletion. Reload your collection before trying again."
          : undefined;
      if (message) {
        reloadRequired.current.set(id, message);
        setConfirmation({ id, phase: 'reload', message });
      } else {
        setConfirmation({ id, phase: 'retry', message: "We couldn't delete this card. Try again." });
      }
    } finally {
      deleteInFlight.current = false;
    }
  }

  const results = collection.kind !== 'loading' && collection.query === query ? collection : { kind: 'loading' } as const;
  const list = results.kind === 'loaded' ? results.data : undefined;
  const count = list ? `${query ? `${list.items.length} of ` : ''}${list.total} ${list.total === 1 ? 'card' : 'cards'}` : '';
  const noMatches = list && list.total > 0 && list.items.length === 0;
  const searchLocked = confirmation?.phase === 'pending';

  return (
    <section className="app-shell page">
      <div className="collection-heading">
        <div>
          <PageHeading key={attempt} title="My flashcards" />
          <p className="collection-count" role="status">{count}</p>
        </div>
        {list?.total !== 0 && (
          <div className="collection-actions">
            {list && <Link className="btn btn-outline-primary action" to="/study">
              {list.total === 1 ? 'Study 1 card' : `Study all ${list.total}`}
            </Link>}
            {aiEnabled && <Link className="btn btn-outline-primary action" to="/flashcards/generate">Generate drafts</Link>}
            <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
          </div>
        )}
      </div>
      <div role="status" className={notice ? 'notice notice-success' : 'visually-hidden'}>{notice}</div>
      {(query || (collection.kind === 'loaded' && collection.data.total > 0)) && list?.total !== 0 && (
        <form role="search" action="/flashcards" method="get" onSubmit={submitSearch} className="field collection-search">
          <label htmlFor="collection-query" className="form-label">Search Hanzi, Pinyin, or English</label>
          <div className="collection-search-controls">
            <input ref={searchInput} id="collection-query" className="form-control" type="search" name="q"
              autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
              value={draft.value} onChange={(event) => setDraft({ query, value: event.target.value })} />
            <button type="submit" className="btn btn-outline-primary action" aria-disabled={searchLocked}>Search</button>
            {query && !noMatches && <Link className="action" to="/flashcards" onClick={clearSearch}
              aria-disabled={searchLocked}>Clear search</Link>}
          </div>
        </form>
      )}
      {results.kind === 'loading' && <p className="quiet-panel">Loading flashcards…</p>}
      {results.kind === 'failed' && (
        <div className="quiet-panel">
          <p role="alert">We couldn't load your flashcards.</p>
          <button type="button" className="btn btn-outline-primary action" onClick={reload}>Try again</button>
        </div>
      )}
      {list && (list.total === 0 ? (
        <div className="quiet-panel">
          <h2>No flashcards yet</h2>
          <p>Add a word you want to remember.</p>
          <div className="collection-actions">
            <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
            {aiEnabled && <Link className="btn btn-outline-primary action" to="/flashcards/generate">Generate drafts</Link>}
          </div>
        </div>
      ) : noMatches ? (
        <div className="quiet-panel search-empty">
          <h2>{query ? `No matches for “${query}”.` : 'No matches'}</h2>
          <Link to="/flashcards" className="action" onClick={clearSearch} aria-disabled={searchLocked}>Clear search</Link>
        </div>
      ) : (
        <ol className="collection-grid" role="list">
          {list.items.map((card) => (
            <FlashcardItem
              key={card.id} card={card} confirmation={confirmation?.id === card.id ? confirmation : undefined}
              deletePending={confirmation?.phase === 'pending'} onRequest={() => openConfirmation(card.id)}
              onCancel={() => setConfirmation(undefined)} onConfirm={() => void confirmDeletion(card.id)} onReload={reload}
            />
          ))}
        </ol>
      ))}
    </section>
  );
}
