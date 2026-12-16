import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { FlashcardDetails } from '../components/FlashcardDetails';
import { FLASHCARD_FIELDS, FlashcardFields } from '../components/FlashcardFields';
import { PageHeading } from '../components/PageHeading';
import { ApiError, UnconfirmedWriteError, createFlashcardsBatch, generateFlashcardDrafts, getAiStatus } from '../services/api';
import type { AiStatus, FieldErrors, FlashcardDraft, GeneratedDraftResponse } from '../types/flashcard';

type EnabledAiStatus = Extract<AiStatus, { enabled: true }>;

type StatusState =
  | { kind: 'loading' }
  | { kind: 'unavailable' }
  | { kind: 'enabled'; status: EnabledAiStatus };

type ReviewDraft = {
  key: string;
  number: number;
  selected: boolean;
  expanded: boolean;
  draft: FlashcardDraft;
  errors: FieldErrors;
};

const DRAFT_FIELD_KEYS = new Set<keyof FlashcardDraft>(FLASHCARD_FIELDS.map(({ key }) => key));
const BATCH_FIELD_PATH = /^items\[(\d+)\]\.([a-zA-Z]+)$/;
const SAVE_REJECTED_MESSAGE = 'No cards were added. Check your drafts and try again.';
const SAVE_UNCONFIRMED_MESSAGE = "We couldn't confirm the save. Check your collection before trying again.";
const SAVE_REJECTED_AFTER_UNCONFIRMED_MESSAGE = "The latest attempt didn't save any cards. We couldn't confirm the earlier save. Check your collection before trying again.";

function toFlashcardDraft(item: GeneratedDraftResponse): FlashcardDraft {
  return {
    term: item.term,
    pronunciation: item.pronunciation,
    meaning: item.meaning,
    exampleSentence: item.exampleSentence ?? '',
    exampleSentencePinyin: item.exampleSentencePinyin ?? '',
    sentenceTranslation: item.sentenceTranslation ?? '',
    notes: item.notes ?? '',
  };
}

function toReviewBatch(drafts: readonly GeneratedDraftResponse[]): ReviewDraft[] {
  return drafts.map((item, index) => ({
    key: String(index + 1),
    number: index + 1,
    selected: true,
    expanded: false,
    draft: toFlashcardDraft(item),
    errors: {},
  }));
}

function mapBatchValidationErrors(
  fieldErrors: Record<string, string | undefined>,
  selectedSnapshot: ReadonlyArray<{ key: string; draft: FlashcardDraft }>,
  reviewId: string,
) {
  const errorsByKey = new Map<string, FieldErrors>();
  let hasUnmappedError = false;

  for (const [path, message] of Object.entries(fieldErrors)) {
    if (!message) continue;
    const match = BATCH_FIELD_PATH.exec(path);
    if (!match) {
      hasUnmappedError = true;
      continue;
    }
    const index = Number(match[1]);
    const field = match[2] as keyof FlashcardDraft;
    const target = selectedSnapshot[index];
    if (!target || !DRAFT_FIELD_KEYS.has(field)) {
      hasUnmappedError = true;
      continue;
    }
    const existing = errorsByKey.get(target.key) ?? {};
    existing[field] = message;
    errorsByKey.set(target.key, existing);
  }

  let firstInvalidFieldId: string | null = null;
  for (const entry of selectedSnapshot) {
    const errors = errorsByKey.get(entry.key);
    if (!errors) continue;
    const firstField = FLASHCARD_FIELDS.find(({ key }) => errors[key]);
    if (firstField) {
      firstInvalidFieldId = `${reviewId}-draft-${entry.key}-${firstField.key}`;
      break;
    }
  }

  return { errorsByKey, firstInvalidFieldId, hasUnmappedError };
}

function generationFailureMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.code === 'AI_RATE_LIMITED' || error.status === 429) {
      return 'Draft generation is busy or temporarily limited. Wait a moment before trying again, or add a flashcard manually.';
    }
    if (error.code === 'AI_INVALID_RESPONSE' || error.status === 502) {
      return 'Draft generation returned an unusable response. Revise your request and try again, or add a flashcard manually.';
    }
    if (error.code === 'AI_UNAVAILABLE' || error.status === 503) {
      return 'Draft generation is unavailable right now. Use New flashcard to add a card manually.';
    }
    if (error.code === 'AI_TIMEOUT' || error.status === 504) {
      return 'Draft generation timed out before completing. Try again, revise your request, or add a flashcard manually.';
    }
    if (error.code === 'CSRF_INVALID' || error.status === 403) {
      return 'The security token expired. Try generating drafts again.';
    }
  }
  return "We couldn't reach draft generation. Check your request and try again, or add a flashcard manually.";
}

/**
 * Two-step draft generation and in-memory review screen; never writes to PostgreSQL on generate, edit, or discard.
 */
export function GenerateFlashcardsPage() {
  const navigate = useNavigate();
  const promptId = useId();
  const reviewId = useId();
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const inFlightRef = useRef(false);
  const saveInFlightRef = useRef(false);
  const pendingFocusFieldRef = useRef<string | null>(null);
  const requestControllerRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(false);
  const requestSeqRef = useRef(0);
  const focusPromptErrorRef = useRef(false);

  const [statusState, setStatusState] = useState<StatusState>({ kind: 'loading' });
  const [prompt, setPrompt] = useState('');
  const [promptError, setPromptError] = useState('');
  const [promptErrorSeq, setPromptErrorSeq] = useState(0);
  const [problem, setProblem] = useState('');
  const [generating, setGenerating] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveProblem, setSaveProblem] = useState('');
  const [saveUnconfirmed, setSaveUnconfirmed] = useState(false);
  const [saveErrorSeq, setSaveErrorSeq] = useState(0);
  const [batch, setBatch] = useState<ReviewDraft[] | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      requestControllerRef.current?.abort();
      requestControllerRef.current = null;
      inFlightRef.current = false;
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    getAiStatus(controller.signal).then(
      (status) => {
        if (controller.signal.aborted) return;
        setStatusState(status.enabled ? { kind: 'enabled', status } : { kind: 'unavailable' });
      },
      () => {
        if (!controller.signal.aborted) setStatusState({ kind: 'unavailable' });
      },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    if (!promptError || !focusPromptErrorRef.current) return;
    focusPromptErrorRef.current = false;
    promptRef.current?.focus();
  }, [promptError, promptErrorSeq]);

  useEffect(() => {
    if (!pendingFocusFieldRef.current) return;
    const targetId = pendingFocusFieldRef.current;
    pendingFocusFieldRef.current = null;
    const field = document.getElementById(targetId);
    if (field instanceof HTMLElement) field.focus();
  }, [batch, saveErrorSeq]);

  async function submitPrompt(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current || statusState.kind !== 'enabled' || batch !== null) return;
    inFlightRef.current = true;
    const seq = ++requestSeqRef.current;
    const controller = new AbortController();
    requestControllerRef.current = controller;
    setGenerating(true);
    setPromptError('');
    setProblem('');
    try {
      const response = await generateFlashcardDrafts(prompt, controller.signal);
      if (!mountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) return;
      const nextBatch = toReviewBatch(response.drafts);
      if (nextBatch.length === 0) {
        setProblem('Draft generation returned an unusable response. Revise your request and try again, or add a flashcard manually.');
        return;
      }
      setBatch(nextBatch);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || seq !== requestSeqRef.current) return;
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const fieldMessage = error.fieldErrors.prompt;
        if (fieldMessage) {
          focusPromptErrorRef.current = true;
          setPromptError(fieldMessage);
          setPromptErrorSeq((value) => value + 1);
        } else {
          setProblem('Check your entries and try again.');
        }
      } else {
        setProblem(generationFailureMessage(error));
      }
    } finally {
      if (requestControllerRef.current === controller) requestControllerRef.current = null;
      if (seq === requestSeqRef.current) inFlightRef.current = false;
      if (mountedRef.current && seq === requestSeqRef.current) setGenerating(false);
    }
  }

  function toggleSelected(key: string) {
    if (saveInFlightRef.current) return;
    setBatch((current) => current?.map((item) => (
      item.key === key ? { ...item, selected: !item.selected } : item
    )) ?? null);
  }

  function toggleExpanded(key: string) {
    if (saveInFlightRef.current) return;
    setBatch((current) => current?.map((item) => (
      item.key === key ? { ...item, expanded: !item.expanded } : item
    )) ?? null);
  }

  function updateDraftField(key: string, field: keyof FlashcardDraft, value: string) {
    if (saveInFlightRef.current) return;
    setBatch((current) => current?.map((item) => {
      if (item.key !== key) return item;
      const errors = item.errors[field] ? { ...item.errors, [field]: undefined } : item.errors;
      return { ...item, draft: { ...item.draft, [field]: value }, errors };
    }) ?? null);
  }

  async function submitBatch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saveInFlightRef.current || batch === null) return;
    const selectedSnapshot = batch
      .filter((item) => item.selected)
      .map((item) => ({ key: item.key, draft: { ...item.draft } }));
    if (selectedSnapshot.length === 0) return;

    saveInFlightRef.current = true;
    pendingFocusFieldRef.current = null;
    setSaving(true);
    setSaveProblem('');
    setBatch((current) => current?.map((item) => ({ ...item, errors: {} })) ?? null);

    try {
      const created = await createFlashcardsBatch(selectedSnapshot.map((entry) => entry.draft));
      if (!mountedRef.current) return;
      const addedCount = created.items.length;
      setBatch(null);
      void navigate('/flashcards', { replace: true, state: { flashcardNotice: 'batchAdded', addedCount } });
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const { errorsByKey, firstInvalidFieldId, hasUnmappedError } = mapBatchValidationErrors(
          error.fieldErrors,
          selectedSnapshot,
          reviewId,
        );
        if (errorsByKey.size > 0) {
          pendingFocusFieldRef.current = firstInvalidFieldId;
          setSaveErrorSeq((value) => value + 1);
          setBatch((current) => current?.map((item) => {
            const mapped = errorsByKey.get(item.key);
            return mapped ? { ...item, expanded: true, errors: mapped } : item;
          }) ?? null);
          if (hasUnmappedError) {
            setSaveProblem(SAVE_REJECTED_MESSAGE);
          }
        } else {
          setSaveProblem(SAVE_REJECTED_MESSAGE);
        }
      } else if (error instanceof UnconfirmedWriteError) {
        setSaveUnconfirmed(true);
      } else {
        setSaveProblem(SAVE_REJECTED_MESSAGE);
      }
    } finally {
      saveInFlightRef.current = false;
      if (mountedRef.current) setSaving(false);
    }
  }

  function discardDrafts() {
    if (saveInFlightRef.current) return;
    pendingFocusFieldRef.current = null;
    setBatch(null);
    setPrompt('');
    setPromptError('');
    setProblem('');
    setSaveProblem('');
    setSaveUnconfirmed(false);
  }

  if (statusState.kind === 'loading') {
    return (
      <section className="app-shell page page-narrow">
        <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
        <PageHeading title="Generate drafts" />
        <p className="quiet-panel page-panel">Checking draft generation…</p>
      </section>
    );
  }

  if (statusState.kind === 'unavailable') {
    return (
      <section className="app-shell page page-narrow">
        <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
        <PageHeading title="Generate drafts" />
        <div className="quiet-panel page-panel">
          <p>Draft generation is unavailable right now. Use New flashcard to add a card manually.</p>
          <div className="collection-actions">
            <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
            <Link className="btn btn-outline-primary action" to="/flashcards">Back to my flashcards</Link>
          </div>
        </div>
      </section>
    );
  }

  if (batch !== null) {
    const selectedCount = batch.filter((item) => item.selected).length;
    const saveLabel = selectedCount === 0
      ? 'Save cards'
      : selectedCount === 1
        ? 'Save 1 card'
        : `Save ${selectedCount} cards`;

    const reviewHeadingId = `${reviewId}-heading`;
    const saveMessage = saveUnconfirmed
      ? saveProblem ? SAVE_REJECTED_AFTER_UNCONFIRMED_MESSAGE : SAVE_UNCONFIRMED_MESSAGE
      : saveProblem;

    return (
      <section className="app-shell page page-narrow" aria-labelledby={reviewHeadingId}>
        <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
        <PageHeading id={reviewHeadingId} title="Review drafts" />
        <p className="review-intro">AI can make mistakes. Check the words, tones, and meanings.</p>
        <p className="review-warning">Leaving or refreshing clears unsaved drafts.</p>
        <p className="collection-count review-status" role="status">
          {selectedCount} of {batch.length} selected · {saveUnconfirmed ? 'Save not confirmed' : saving ? 'Saving…' : 'Nothing saved yet'}
        </p>
        <div className="review-form">
          <div className={saveMessage ? 'notice notice-error save-problem' : 'visually-hidden'}>
            <p role="alert" className="save-problem-message">{saveMessage}</p>
            {saveUnconfirmed && (
              <a
                className="btn btn-outline-primary action"
                href="/flashcards"
                target="_blank"
                rel="noopener noreferrer"
                aria-description="Opens in a new tab"
              >
                Check collection
              </a>
            )}
          </div>
          {batch.map((item) => {
            const checkboxId = `${reviewId}-include-${item.key}`;
            const editorId = `${reviewId}-editor-${item.key}`;
            return (
              <fieldset className="card vocabulary-card draft-card" key={item.key}>
                <legend className="draft-legend">Draft {item.number}</legend>
                <div className="draft-header">
                  <div className="draft-select">
                    <input
                      id={checkboxId}
                      type="checkbox"
                      className="draft-checkbox"
                      checked={item.selected}
                      disabled={saving}
                      onChange={() => toggleSelected(item.key)}
                    />
                    <label htmlFor={checkboxId} className="draft-select-label">Include draft {item.number}</label>
                  </div>
                  <div className="draft-summary">
                    <p className="draft-term" lang="zh-Hans">{item.draft.term}</p>
                    <p className="pronunciation" lang="zh-Latn-pinyin">{item.draft.pronunciation}</p>
                    <p className="meaning">{item.draft.meaning}</p>
                  </div>
                  <button
                    type="button"
                    className="btn btn-outline-primary action draft-edit-toggle"
                    aria-expanded={item.expanded}
                    aria-controls={editorId}
                    disabled={saving}
                    onClick={() => toggleExpanded(item.key)}
                  >
                    Edit draft {item.number}
                  </button>
                </div>
                <FlashcardDetails card={item.draft} />
                <div id={editorId} hidden={!item.expanded} className="draft-editor">
                  {item.expanded && (
                    <FlashcardFields
                      idPrefix={`${reviewId}-draft-${item.key}`}
                      namePrefix={`draft-${item.key}-`}
                      draft={item.draft}
                      errors={item.errors}
                      readOnly={saving}
                      onChange={(field, value) => updateDraftField(item.key, field, value)}
                    />
                  )}
                </div>
              </fieldset>
            );
          })}
          {selectedCount === 0 && <p className="draft-selection-hint">Select at least one draft to save.</p>}
          <div className="draft-actions">
            <button type="button" className="btn btn-outline-primary action" disabled={saving} onClick={discardDrafts}>
              Discard drafts
            </button>
            {/* Keep review inputs outside the Save form so Enter cannot submit from an editor. */}
            <form method="post" action="/api/flashcards/batch" onSubmit={submitBatch}>
              <button type="submit" className="btn btn-primary action" disabled={saving || selectedCount === 0}>
                {saving ? 'Saving…' : saveLabel}
              </button>
            </form>
          </div>
        </div>
      </section>
    );
  }

  const aiStatus = statusState.status;
  const describedBy = [`${promptId}-hint`, promptError && `${promptId}-error`].filter(Boolean).join(' ');

  return (
    <section className="app-shell page page-narrow">
      <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
      <PageHeading title="Generate drafts" />
      <form className="editor" method="post" noValidate onSubmit={submitPrompt}>
        <div role="alert" className={problem ? 'notice notice-error' : 'visually-hidden'}>{problem}</div>
        <div className="field">
          <label className="form-label" htmlFor={promptId}>What would you like to learn?</label>
          <textarea
            ref={promptRef}
            id={promptId}
            name="prompt"
            rows={3}
            className={`form-control${promptError ? ' field-invalid' : ''}`}
            value={prompt}
            readOnly={generating}
            aria-required="true"
            aria-invalid={promptError ? true : undefined}
            aria-describedby={describedBy}
            onChange={(event) => {
              setPrompt(event.target.value);
              if (promptError) setPromptError('');
            }}
          />
          <p className="field-hint" id={`${promptId}-hint`}>
            Example: “Give me five beginner words for ordering lunch.” Up to {aiStatus.maxPromptLength} characters; up to five drafts can be returned.
          </p>
          {promptError && <p className="field-error" id={`${promptId}-error`}>{promptError}</p>}
        </div>
        <p className="quiet-panel ai-disclosure">{aiStatus.notice}</p>
        <div className="editor-actions">
          <Link className="btn btn-outline-primary action" to="/flashcards/new">New flashcard</Link>
          <button type="submit" className="btn btn-primary action" disabled={generating}>
            {generating ? 'Generating…' : 'Generate drafts'}
          </button>
        </div>
      </form>
    </section>
  );
}
