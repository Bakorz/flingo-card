import type { Flashcard } from '../types/flashcard';
import type {
  Category,
  Deck,
  FlashcardAssignment,
  Folder,
  OrganizationData,
  ParsedScopeParam,
  Scope,
} from '../types/organization';

export type GroupKind = 'folder' | 'deck' | 'category';

const ISO_CONTROL_PATTERN = /\p{Cc}/u;
const BOUNDARY_WHITESPACE_PATTERN = /^[\p{Zs}\p{Zl}\p{Zp}\uFEFF]+|[\p{Zs}\p{Zl}\p{Zp}\uFEFF]+$/gu;

export function hasIsoControl(value: string): boolean {
  return ISO_CONTROL_PATTERN.test(value);
}

export function trimGroupNameBoundary(value: string): string {
  return value.replace(BOUNDARY_WHITESPACE_PATTERN, '');
}

export function isValidGroupName(value: unknown): value is string {
  return typeof value === 'string' && !hasIsoControl(value) && trimGroupNameBoundary(value).length > 0;
}

export function isReadableGroupName(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0 && !hasIsoControl(value);
}

export function isBlankGroupName(value: string): boolean {
  return trimGroupNameBoundary(value).length === 0;
}

export function formatGroupDisplayName(groupType: GroupKind, group: { id: number; name: string }): string {
  return isBlankGroupName(group.name) ? `Unnamed ${groupType} #${group.id}` : group.name;
}

export type OrganizationIndex = {
  foldersById: Map<number, Folder>;
  decksById: Map<number, Deck>;
  categoriesById: Map<number, Category>;
  decksByFolderId: Map<number, Deck[]>;
  assignmentsByCardId: Map<number, FlashcardAssignment>;
  deckCardCounts: Map<number, number>;
  folderCardCounts: Map<number, number>;
  folderDeckCounts: Map<number, number>;
  categoryCardCounts: Map<number, number>;
  assignedToDeckCount: number;
};

export type ResolvedScope =
  | { exists: false }
  | { exists: true; scope: Scope; raw: string; label: string };

const SCOPED_GROUP_PATTERN = /^(deck|folder|category):([1-9]\d*)$/;

export function parseScopeParam(params: URLSearchParams): ParsedScopeParam {
  const values = params.getAll('scope');
  if (values.length === 0) return { status: 'none' };
  if (values.length > 1) return { status: 'invalid', raw: values.join(',') };
  const raw = values[0]!;
  if (raw === 'unfiled') {
    return { status: 'valid', scope: { kind: 'unfiled' }, raw };
  }
  const match = SCOPED_GROUP_PATTERN.exec(raw);
  if (!match) return { status: 'invalid', raw };
  const id = Number(match[2]);
  if (!Number.isSafeInteger(id) || id <= 0) {
    return { status: 'invalid', raw };
  }
  return {
    status: 'valid',
    scope: { kind: match[1] as 'deck' | 'folder' | 'category', id },
    raw,
  };
}

export function formatScope(scope: Scope): string {
  return scope.kind === 'unfiled' ? 'unfiled' : `${scope.kind}:${scope.id}`;
}

export function formatDeckQualifiedName(
  deck: Deck,
  foldersById: ReadonlyMap<number, Folder>,
): string {
  const deckName = formatGroupDisplayName('deck', deck);
  if (deck.folderId === null) return deckName;
  const folder = foldersById.get(deck.folderId);
  return folder ? `${deckName} · ${formatGroupDisplayName('folder', folder)}` : deckName;
}

export function buildOrganizationIndex(data: OrganizationData): OrganizationIndex {
  const foldersById = new Map<number, Folder>();
  for (const folder of data.folders) foldersById.set(folder.id, folder);

  const decksById = new Map<number, Deck>();
  const decksByFolderId = new Map<number, Deck[]>();
  const folderDeckCounts = new Map<number, number>();
  for (const deck of data.decks) {
    decksById.set(deck.id, deck);
    if (deck.folderId !== null && foldersById.has(deck.folderId)) {
      const group = decksByFolderId.get(deck.folderId) ?? [];
      group.push(deck);
      decksByFolderId.set(deck.folderId, group);
      folderDeckCounts.set(deck.folderId, (folderDeckCounts.get(deck.folderId) ?? 0) + 1);
    }
  }

  const categoriesById = new Map<number, Category>();
  for (const category of data.categories) categoriesById.set(category.id, category);

  const assignmentsByCardId = new Map<number, FlashcardAssignment>();
  const deckCardCounts = new Map<number, number>();
  const folderCardCounts = new Map<number, number>();
  const categoryCardCounts = new Map<number, number>();
  const cardsWithDeck = new Set<number>();

  for (const assignment of data.assignments) {
    assignmentsByCardId.set(assignment.flashcardId, assignment);
    if (assignment.deckId !== null && !cardsWithDeck.has(assignment.flashcardId)) {
      const deck = decksById.get(assignment.deckId);
      if (deck) {
        cardsWithDeck.add(assignment.flashcardId);
        deckCardCounts.set(deck.id, (deckCardCounts.get(deck.id) ?? 0) + 1);
        if (deck.folderId !== null && foldersById.has(deck.folderId)) {
          folderCardCounts.set(deck.folderId, (folderCardCounts.get(deck.folderId) ?? 0) + 1);
        }
      }
    }
    const seenCategories = new Set<number>();
    for (const categoryId of assignment.categoryIds) {
      if (!seenCategories.has(categoryId) && categoriesById.has(categoryId)) {
        seenCategories.add(categoryId);
        categoryCardCounts.set(categoryId, (categoryCardCounts.get(categoryId) ?? 0) + 1);
      }
    }
  }

  return {
    foldersById,
    decksById,
    categoriesById,
    decksByFolderId,
    assignmentsByCardId,
    deckCardCounts,
    folderCardCounts,
    folderDeckCounts,
    categoryCardCounts,
    assignedToDeckCount: cardsWithDeck.size,
  };
}

export function unfiledCount(totalCards: number, index: OrganizationIndex): number {
  return Math.max(0, totalCards - index.assignedToDeckCount);
}

export function resolveScope(scope: Scope, index: OrganizationIndex): ResolvedScope {
  const raw = formatScope(scope);
  if (scope.kind === 'unfiled') {
    return { exists: true, scope, raw, label: 'Unfiled' };
  }
  if (scope.kind === 'folder') {
    const folder = index.foldersById.get(scope.id);
    return folder ? { exists: true, scope, raw, label: formatGroupDisplayName('folder', folder) } : { exists: false };
  }
  if (scope.kind === 'deck') {
    const deck = index.decksById.get(scope.id);
    return deck ? { exists: true, scope, raw, label: formatGroupDisplayName('deck', deck) } : { exists: false };
  }
  const category = index.categoriesById.get(scope.id);
  return category ? { exists: true, scope, raw, label: formatGroupDisplayName('category', category) } : { exists: false };
}

export function scopeCardCount(scope: Scope, totalCards: number, index: OrganizationIndex): number {
  if (scope.kind === 'unfiled') return unfiledCount(totalCards, index);
  if (scope.kind === 'folder') return index.folderCardCounts.get(scope.id) ?? 0;
  if (scope.kind === 'deck') return index.deckCardCounts.get(scope.id) ?? 0;
  return index.categoryCardCounts.get(scope.id) ?? 0;
}

export function isCardInScope(cardId: number, scope: Scope, index: OrganizationIndex): boolean {
  const assignment = index.assignmentsByCardId.get(cardId);
  if (scope.kind === 'unfiled') {
    return assignment === undefined || assignment.deckId === null || !index.decksById.has(assignment.deckId);
  }
  if (scope.kind === 'deck') {
    return assignment?.deckId === scope.id;
  }
  if (scope.kind === 'folder') {
    if (assignment === undefined || assignment.deckId === null) return false;
    return index.decksById.get(assignment.deckId)?.folderId === scope.id;
  }
  return assignment?.categoryIds.includes(scope.id) ?? false;
}

export function filterCardsByScope(
  cards: readonly Flashcard[],
  scope: Scope,
  index: OrganizationIndex,
): Flashcard[] {
  return cards.filter((card) => isCardInScope(card.id, scope, index));
}

export function isValidReturnTo(value: unknown): value is string {
  return typeof value === 'string' && /^\/flashcards(?:$|\?)/.test(value) && !value.startsWith('//');
}
