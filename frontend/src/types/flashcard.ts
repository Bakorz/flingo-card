export type FlashcardDraft = {
  term: string;
  pronunciation: string;
  meaning: string;
  exampleSentence: string;
  exampleSentencePinyin: string;
  sentenceTranslation: string;
  notes: string;
};

export type Flashcard = Pick<FlashcardDraft, 'term' | 'pronunciation' | 'meaning'> & {
  id: number;
  languageCode: string;
  createdAt: string;
  updatedAt: string;
  exampleSentence: string | null;
  exampleSentencePinyin: string | null;
  sentenceTranslation: string | null;
  notes: string | null;
};

export type FlashcardList = { items: Flashcard[]; total: number; cardSetVersion?: string };
export type FieldErrors = Partial<Record<keyof FlashcardDraft, string>>;

export type AiStatus =
  | { enabled: false }
  | { enabled: true; provider: string; notice: string; maxPromptLength: number };

export type GeneratedDraftResponse = {
  term: string;
  pronunciation: string;
  meaning: string;
  exampleSentence?: string | null;
  exampleSentencePinyin?: string | null;
  sentenceTranslation?: string | null;
  notes?: string | null;
};

export type GenerateDraftsResponse = { drafts: GeneratedDraftResponse[] };

export type BatchCreateFlashcardsResponse = { items: Flashcard[] };
