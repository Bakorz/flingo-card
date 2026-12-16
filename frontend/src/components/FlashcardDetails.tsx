export type FlashcardDetailFields = {
  exampleSentence?: string | null;
  exampleSentencePinyin?: string | null;
  sentenceTranslation?: string | null;
  notes?: string | null;
};

export function hasFlashcardDetails(card: FlashcardDetailFields) {
  return Boolean(
    card.exampleSentence?.trim()
    || card.exampleSentencePinyin?.trim()
    || card.sentenceTranslation?.trim()
    || card.notes?.trim(),
  );
}

export function FlashcardDetails({ card }: { card: FlashcardDetailFields }) {
  const { exampleSentence, exampleSentencePinyin, sentenceTranslation, notes } = card;
  if (!hasFlashcardDetails(card)) return null;

  return (
    <dl className="flashcard-details">
      {exampleSentence?.trim() && <><dt>Example sentence</dt><dd lang="zh-Hans">{exampleSentence}</dd></>}
      {exampleSentencePinyin?.trim() && <><dt>Example sentence Pinyin</dt><dd lang="zh-Latn-pinyin">{exampleSentencePinyin}</dd></>}
      {sentenceTranslation?.trim() && <><dt>Sentence translation</dt><dd>{sentenceTranslation}</dd></>}
      {notes?.trim() && <><dt>Notes</dt><dd>{notes}</dd></>}
    </dl>
  );
}
