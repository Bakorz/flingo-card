export type Folder = {
  id: number;
  name: string;
};

export type Deck = {
  id: number;
  name: string;
  folderId: number | null;
};

export type Category = {
  id: number;
  name: string;
};

export type FlashcardAssignment = {
  flashcardId: number;
  deckId: number | null;
  categoryIds: number[];
};

export type OrganizationData = {
  folders: Folder[];
  decks: Deck[];
  categories: Category[];
  assignments: FlashcardAssignment[];
  cardSetVersion?: string;
};

export type Scope =
  | { kind: 'unfiled' }
  | { kind: 'folder'; id: number }
  | { kind: 'deck'; id: number }
  | { kind: 'category'; id: number };

export type ParsedScopeParam =
  | { status: 'none' }
  | { status: 'invalid'; raw: string }
  | { status: 'valid'; scope: Scope; raw: string };
