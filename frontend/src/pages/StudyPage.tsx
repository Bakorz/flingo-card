import { useEffect, useEffectEvent, useId, useState, type MouseEvent } from 'react';
import { Link } from 'react-router-dom';
import { FlashcardDetails } from '../components/FlashcardDetails';
import { PageHeading } from '../components/PageHeading';
import { listFlashcards } from '../services/api';
import type { Flashcard } from '../types/flashcard';

type SessionState = { kind: 'loading' | 'failed' }
  | { kind: 'loaded'; cards: Flashcard[]; index: number; revealed: boolean; shuffled: boolean };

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
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<SessionState>({ kind: 'loading' });
  const answerId = useId();

  useEffect(() => {
    const controller = new AbortController();
    listFlashcards(controller.signal).then(
      ({ items }) => {
        if (!controller.signal.aborted) setState({ kind: 'loaded', cards: items, index: 0, revealed: false, shuffled: false });
      },
      () => { if (!controller.signal.aborted) setState({ kind: 'failed' }); },
    );
    return () => controller.abort();
  }, [attempt]);

  function toggleAnswer() {
    setState((current) => current.kind === 'loaded' && current.cards.length
      ? { ...current, revealed: !current.revealed } : current);
  }

  function handleSurfaceClick(event: MouseEvent<HTMLElement>) {
    if (!event.detail || (event.target instanceof Element && event.target.closest('button'))) return;
    if (window.getSelection()?.isCollapsed === false) return;
    toggleAnswer();
  }

  function move(step: -1 | 1) {
    setState((current) => {
      if (current.kind !== 'loaded') return current;
      const index = current.index + step;
      return index < 0 || index >= current.cards.length ? current : { ...current, index, revealed: false, shuffled: false };
    });
  }

  function shuffle() {
    if (state.kind !== 'loaded' || state.cards.length < 2) return;
    setState({ ...state, cards: shuffleCards(state.cards), index: 0, revealed: false, shuffled: true });
  }

  const onShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (state.kind !== 'loaded' || !state.cards.length || event.defaultPrevented || event.isComposing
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

  const card = state.kind === 'loaded' ? state.cards[state.index] : undefined;
  return (
    <section className="app-shell page page-narrow">
      <div className="study-toolbar">
        <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
        {state.kind === 'loaded' && state.cards.length > 1 && (
          <button type="button" className="btn btn-outline-primary action" onClick={shuffle}>Shuffle</button>
        )}
      </div>
      <PageHeading title="Study" />
      {state.kind === 'loading' && <p className="quiet-panel page-panel">Loading flashcards…</p>}
      {state.kind === 'failed' && (
        <div className="quiet-panel page-panel">
          <p role="alert">We couldn't load your flashcards.</p>
          <button type="button" className="btn btn-outline-primary action" onClick={() => {
            setState({ kind: 'loading' });
            setAttempt((value) => value + 1);
          }}>Try again</button>
        </div>
      )}
      {state.kind === 'loaded' && (!card ? (
        <div className="quiet-panel page-panel">
          <h2>Add a flashcard to start studying</h2>
          <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
        </div>
      ) : (
        <div className="study-session">
          <p className="study-position" role="status" aria-atomic="true">
            <span>{state.index + 1} of {state.cards.length}</span>
            <span className="visually-hidden">: <span lang="zh-Hans">{card.term}</span>{state.shuffled && '. Shuffled.'}</span>
          </p>
          <progress className="study-progress" value={state.index + 1} max={state.cards.length} aria-hidden="true" />
          <article className="study-card" onClick={handleSurfaceClick}>
            <h2 className="study-prompt" lang="zh-Hans">{card.term}</h2>
            <div id={answerId} hidden={!state.revealed} className="study-answer">
              {state.revealed && (
                <>
                  <p className="study-pinyin" lang="zh-Latn-pinyin">{card.pronunciation}</p>
                  <p className="study-meaning">{card.meaning}</p>
                  <FlashcardDetails card={card} />
                </>
              )}
            </div>
            <button
              type="button" className="btn btn-primary action" aria-expanded={state.revealed}
              aria-controls={answerId} aria-keyshortcuts="Space" onClick={toggleAnswer}
            >{state.revealed ? 'Hide answer' : 'Show answer'}</button>
          </article>
          <div className="study-navigation">
            <button
              type="button" className="btn btn-outline-primary action" aria-disabled={state.index === 0}
              aria-keyshortcuts="ArrowLeft" onClick={() => move(-1)}
            >Previous</button>
            <button
              type="button" className="btn btn-outline-primary action" aria-disabled={state.index === state.cards.length - 1}
              aria-keyshortcuts="ArrowRight" onClick={() => move(1)}
            >Next</button>
          </div>
          <p className="study-shortcuts">
            <kbd>Space</kbd> to flip{state.cards.length > 1 && <>, <kbd>←</kbd> <kbd>→</kbd> to move</>}
            {' when no controls are focused.'}
          </p>
        </div>
      ))}
    </section>
  );
}
