import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ApiError, UnconfirmedWriteError, cardNotFound } from '../services/api';
import type { FieldErrors, FlashcardDraft } from '../types/flashcard';
import { BLANK_FLASHCARD_DRAFT, FLASHCARD_FIELDS, FlashcardFields } from './FlashcardFields';

type Props = {
  initialDraft?: FlashcardDraft;
  saveLabel: string;
  onSave: (draft: FlashcardDraft) => Promise<unknown>;
  onSuccess: () => void;
};

export function FlashcardForm({ initialDraft = BLANK_FLASHCARD_DRAFT, saveLabel, onSave, onSuccess }: Props) {
  const formId = useId();
  const form = useRef<HTMLFormElement>(null);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const firstError = useRef<keyof FlashcardDraft | null>(null);
  const [draft, setDraft] = useState(initialDraft);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [problem, setProblem] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (!firstError.current) return;
    const field = form.current?.elements.namedItem(firstError.current);
    if (field instanceof HTMLElement) field.focus();
    firstError.current = null;
  }, [errors]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setErrors({});
    setProblem('');
    try {
      await onSave(draft);
      if (mounted.current) onSuccess();
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.code === 'VALIDATION_ERROR') {
        const next = error.fieldErrors;
        firstError.current = FLASHCARD_FIELDS.find(({ key }) => next[key])?.key ?? null;
        setErrors(next);
        if (!firstError.current) setProblem('Check your entries and try again.');
      } else {
        setProblem(error instanceof ApiError && error.code === 'NOT_FOUND'
          ? cardNotFound
          : error instanceof UnconfirmedWriteError
            ? "We couldn't confirm the save. Check your collection before trying again."
            : "We couldn't save this card. Try again.");
      }
    } finally {
      inFlight.current = false;
      if (mounted.current) setSaving(false);
    }
  }

  return (
    <form ref={form} className="editor" method="post" noValidate onSubmit={submit}>
      <div role="alert" className={problem ? 'notice notice-error' : 'visually-hidden'}>{problem}</div>
      <FlashcardFields
        idPrefix={formId}
        draft={draft}
        errors={errors}
        readOnly={saving}
        onChange={(field, value) => {
          setDraft((current) => ({ ...current, [field]: value }));
          if (errors[field]) setErrors((current) => ({ ...current, [field]: undefined }));
        }}
      />
      <div className="editor-actions">
        <Link className="btn btn-outline-primary action" to="/flashcards">Cancel</Link>
        <button type="submit" className="btn btn-primary action" disabled={saving}>{saving ? 'Saving…' : saveLabel}</button>
      </div>
      <span role="status" className="visually-hidden">{saving && 'Saving flashcard…'}</span>
    </form>
  );
}
