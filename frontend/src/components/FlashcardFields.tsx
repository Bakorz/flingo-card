import type { ChangeEvent } from 'react';
import type { FieldErrors, FlashcardDraft } from '../types/flashcard';

export const FLASHCARD_FIELDS = [
  { key: 'term', label: 'Hanzi', required: true, lang: 'zh-Hans' },
  { key: 'pronunciation', label: 'Pinyin', required: true, lang: 'zh-Latn-pinyin' },
  { key: 'meaning', label: 'English meaning', required: true, lang: 'en' },
  { key: 'exampleSentence', label: 'Example sentence', required: false, lang: 'zh-Hans' },
  { key: 'exampleSentencePinyin', label: 'Example sentence Pinyin', required: false, lang: 'zh-Latn-pinyin' },
  { key: 'sentenceTranslation', label: 'Sentence translation', required: false, lang: 'en' },
  { key: 'notes', label: 'Notes', required: false, lang: 'en' },
] as const;

export const BLANK_FLASHCARD_DRAFT: FlashcardDraft = {
  term: '',
  pronunciation: '',
  meaning: '',
  exampleSentence: '',
  exampleSentencePinyin: '',
  sentenceTranslation: '',
  notes: '',
};

type Props = {
  idPrefix: string;
  namePrefix?: string;
  draft: FlashcardDraft;
  errors?: FieldErrors;
  readOnly?: boolean;
  onChange: (field: keyof FlashcardDraft, value: string) => void;
};

/**
 * Renders the seven shared flashcard editor fields in standard order without HTML5 validation attributes.
 */
export function FlashcardFields({ idPrefix, namePrefix = '', draft, errors = {}, readOnly = false, onChange }: Props) {
  return (
    <>
      {FLASHCARD_FIELDS.map(({ key, label, required, lang }) => {
        const id = `${idPrefix}-${key}`;
        const error = errors[key];
        const hint = key === 'pronunciation';
        const describedBy = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ');
        const inputProps = {
          id,
          name: `${namePrefix}${key}`,
          lang,
          value: draft[key],
          readOnly,
          'aria-required': required || undefined,
          'aria-invalid': error ? true : undefined,
          'aria-describedby': describedBy || undefined,
          className: `form-control${error ? ' field-invalid' : ''}`,
          onChange: (event: ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => onChange(key, event.target.value),
        };
        return (
          <div className="field" key={key}>
            <label className="form-label" htmlFor={id}>
              {label} <span className="field-status" aria-hidden="true">({required ? 'required' : 'optional'})</span>
            </label>
            {required ? (
              <input
                type="text"
                {...inputProps}
                spellCheck={key === 'meaning'}
                onKeyDown={(event) => {
                  // Preserve the manual form's guard; review editors have no form owner.
                  if (event.currentTarget.form && event.key === 'Enter'
                    && (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229)) {
                    event.preventDefault();
                  }
                }}
              />
            ) : (
              <textarea rows={2} {...inputProps} spellCheck={key === 'exampleSentencePinyin' ? false : undefined} />
            )}
            {hint && <p className="field-hint" id={`${id}-hint`}>Include tone marks when you can.</p>}
            {error && <p className="field-error" id={`${id}-error`}>{error}</p>}
          </div>
        );
      })}
    </>
  );
}
