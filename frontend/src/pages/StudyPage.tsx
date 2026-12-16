import { useEffect, useEffectEvent, useId, useMemo, useState, type MouseEvent } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { FlashcardDetails } from '../components/FlashcardDetails';
import { PageHeading } from '../components/PageHeading';
import { getOrganization, listFlashcards } from '../services/api';
import type { Flashcard } from '../types/flashcard';
import {
  buildOrganizationIndex,
  filterCardsByScope,
  isValidReturnTo,
  parseScopeParam,
  resolveScope,
} from '../utils/organization';

type SessionState =
  | { kind: 'loading'; scopeKey: string }
  | { kind: 'failed'; scopeKey: string }
  | { kind: 'missing'; scopeKey: string }
  | {
      kind: 'loaded';
      scopeKey: string;
      title: string;
      emptyGroupLabel?: string;
      cards: Flashcard[];
      index: number;
      revealed: boolean;
      shuffled: boolean;
    };

const interactive = [
  'button', 'input', 'textarea', 'select', 'a[href]', 'summary', '[contenteditable]:not([contenteditable="false"])',
  'audio[controls]', 'video[controls]', '[tabindex]:not([tabindex="-1"])',
  '[role="button"]', '[role="link"]', '[role="textbox"]', '[role="combobox"]',
].join(',');

function shuffleCards(cards: readonly Flashcard[]) {
  // Fisher–Yates over a copy: each card stays in the session exactly once.
  const result = [...cards];
  for (let index = result.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(Math.random() * (index + 1));
    [result[index], result[swap]] = [result[swap]!, result[index]!];
  }
  return result;
}

export function StudyPage() {
  const [params] = useSearchParams();
  const location = useLocation();
  const parsedScope = useMemo(() => parseScopeParam(params), [params]);
  const scopeKey = parsedScope.status === 'valid'
    ? parsedScope.raw
    : parsedScope.status === 'invalid'
      ? `invalid:${parsedScope.raw}`
      : 'all';

  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SessionState>({ kind: 'loading', scopeKey });
  const answerId = useId();

  useEffect(() => {
    if (parsedScope.status === 'invalid') return;

    const controller = new AbortController();
    if (parsedScope.status === 'none') {
      // Study all must remain independent of organization reads.
      listFlashcards(controller.signal).then(
        ({ items }) => {
          if (!controller.signal.aborted) {
            setState({
              kind: 'loaded',
              scopeKey,
              title: 'Study',
              cards: items,
              index: 0,
              revealed: false,
              shuffled: false,
            });
          }
        },
        () => {
          if (!controller.signal.aborted) setState({ kind: 'failed', scopeKey });
        },
      );
      return () => controller.abort();
    }

    const activeScope = parsedScope.scope;
    const readPair = () => Promise.all([
      listFlashcards(controller.signal),
      getOrganization(controller.signal),
    ]);
    readPair().then((pair) => {
      if (!controller.signal.aborted && pair[0].cardSetVersion !== pair[1].cardSetVersion) return readPair();
      return pair;
    }).then(
      ([{ items, cardSetVersion }, org]) => {
        if (controller.signal.aborted) return;
        if (cardSetVersion !== org.cardSetVersion) {
          setState({ kind: 'failed', scopeKey });
          return;
        }
        const orgIndex = buildOrganizationIndex(org);
        const resolved = resolveScope(activeScope, orgIndex);
        if (!resolved.exists) {
          setState({ kind: 'missing', scopeKey });
          return;
        }
        const scopedCards = filterCardsByScope(items, activeScope, orgIndex);
        setState({
          kind: 'loaded',
          scopeKey,
          title: `Study — ${resolved.label}`,
          emptyGroupLabel: resolved.label,
          cards: scopedCards,
          index: 0,
          revealed: false,
          shuffled: false,
        });
      },
      () => {
        if (!controller.signal.aborted) setState({ kind: 'failed', scopeKey });
      },
    );
    return () => controller.abort();
  }, [attempt, parsedScope, scopeKey]);

  const activeView = parsedScope.status === 'invalid'
    ? ({ kind: 'invalid' } as const)
    : state.scopeKey === scopeKey
      ? state
      : ({ kind: 'loading', scopeKey } as const);

  function toggleAnswer() {
    setState((current) => current.kind === 'loaded' && current.scopeKey === scopeKey && current.cards.length
      ? { ...current, revealed: !current.revealed } : current);
  }

  function handleSurfaceClick(event: MouseEvent<HTMLElement>) {
    if (!event.detail || (event.target instanceof Element && event.target.closest('button'))) return;
    if (window.getSelection()?.isCollapsed === false) return;
    toggleAnswer();
  }

  function move(step: -1 | 1) {
    setState((current) => {
      if (current.kind !== 'loaded' || current.scopeKey !== scopeKey) return current;
      const index = current.index + step;
      return index < 0 || index >= current.cards.length ? current : { ...current, index, revealed: false, shuffled: false };
    });
  }

  function shuffle() {
    if (activeView.kind !== 'loaded' || activeView.cards.length < 2) return;
    setState({ ...activeView, cards: shuffleCards(activeView.cards), index: 0, revealed: false, shuffled: true });
  }

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (activeView.kind !== 'loaded' || !activeView.cards.length || event.defaultPrevented || event.isComposing
      || event.keyCode === 229 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    if (event.composedPath().some((target) => target instanceof Element && target.matches(interactive))
      || window.getSelection()?.isCollapsed === false) return;
    if (event.key !== ' ' && event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return;
    event.preventDefault();
    if (event.repeat) return;
    if (event.key === ' ') toggleAnswer();
    else move(event.key === 'ArrowLeft' ? -1 : 1);
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => onShortcut(event);
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const validReturnTo = isValidReturnTo(location.state?.returnTo) ? location.state.returnTo : undefined;
  const backTarget = activeView.kind === 'invalid' || activeView.kind === 'missing'
    ? '/flashcards'
    : validReturnTo ?? (parsedScope.status === 'valid' ? `/flashcards?scope=${parsedScope.raw}` : '/flashcards');

  const headingTitle = activeView.kind === 'loaded'
    ? activeView.title
    : parsedScope.status === 'none'
      ? 'Study'
      : 'Study group';

  const card = activeView.kind === 'loaded' ? activeView.cards[activeView.index] : undefined;

  return (
    <section className="app-shell page page-narrow">
      <div className="study-toolbar">
        <Link to={backTarget} className="back-link">Back to my flashcards</Link>
        {activeView.kind === 'loaded' && activeView.cards.length > 1 && (
          <button type="button" className="btn btn-outline-primary action" onClick={shuffle}>Shuffle</button>
        )}
      </div>
      <PageHeading title={headingTitle} />
      {activeView.kind === 'invalid' && (
        <div className="quiet-panel page-panel">
          <p role="alert">That study group link isn't valid.</p>
          <Link className="btn btn-outline-primary action" to="/flashcards">Back to my flashcards</Link>
        </div>
      )}
      {activeView.kind === 'loading' && <p className="quiet-panel page-panel">Loading flashcards…</p>}
      {activeView.kind === 'failed' && (
        <div className="quiet-panel page-panel">
          <p role="alert">
            {parsedScope.status === 'valid'
              ? "We couldn't load this study group."
              : "We couldn't load your flashcards."}
          </p>
          <button type="button" className="btn btn-outline-primary action" onClick={() => {
            setState({ kind: 'loading', scopeKey });
            setAttempt((value) => value + 1);
          }}>Try again</button>
        </div>
      )}
      {activeView.kind === 'missing' && (
        <div className="quiet-panel page-panel">
          <p role="alert">This group is no longer in your collection.</p>
          <Link className="btn btn-outline-primary action" to="/flashcards">Back to my flashcards</Link>
        </div>
      )}
      {activeView.kind === 'loaded' && (!card ? (
        activeView.emptyGroupLabel ? (
          <div className="quiet-panel page-panel">
            <h2 className="group-name">{`No cards in ${activeView.emptyGroupLabel} to study`}</h2>
            <Link className="btn btn-outline-primary action" to={backTarget}>Back to my flashcards</Link>
          </div>
        ) : (
          <div className="quiet-panel page-panel">
            <h2>Add a flashcard to start studying</h2>
            <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
          </div>
        )
      ) : (
        <div className="study-session">
          <p className="study-position" role="status" aria-atomic="true">
            <span>{activeView.index + 1} of {activeView.cards.length}</span>
            <span className="visually-hidden">: <span lang="zh-Hans">{card.term}</span>{activeView.shuffled && '. Shuffled.'}</span>
          </p>
          <progress className="study-progress" value={activeView.index + 1} max={activeView.cards.length} aria-hidden="true" />
          <article className="study-card" onClick={handleSurfaceClick}>
            <h2 className="study-prompt" lang="zh-Hans">{card.term}</h2>
            <div id={answerId} hidden={!activeView.revealed} className="study-answer">
              {activeView.revealed && (
                <>
                  <p className="study-pinyin" lang="zh-Latn-pinyin">{card.pronunciation}</p>
                  <p className="study-meaning">{card.meaning}</p>
                  <FlashcardDetails card={card} />
                </>
              )}
            </div>
            <button
              type="button" className="btn btn-primary action" aria-expanded={activeView.revealed}
              aria-controls={answerId} aria-keyshortcuts="Space" onClick={toggleAnswer}
            >{activeView.revealed ? 'Hide answer' : 'Show answer'}</button>
          </article>
          <div className="study-navigation">
            <button
              type="button" className="btn btn-outline-primary action" aria-disabled={activeView.index === 0}
              aria-keyshortcuts="ArrowLeft" onClick={() => move(-1)}
            >Previous</button>
            <button
              type="button" className="btn btn-outline-primary action" aria-disabled={activeView.index === activeView.cards.length - 1}
              aria-keyshortcuts="ArrowRight" onClick={() => move(1)}
            >Next</button>
          </div>
          <p className="study-shortcuts">
            <kbd>Space</kbd> to flip{activeView.cards.length > 1 && <>, <kbd>←</kbd> <kbd>→</kbd> to move</>}
            {' when no controls are focused.'}
          </p>
        </div>
      ))}
    </section>
  );
}
