import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import {
  createFlashcard,
  deleteFlashcard,
  getAiStatus,
  getFlashcard,
  getOrganization,
  listFlashcards,
  updateFlashcard,
  updateFlashcardOrganization,
} from './services/api';
import type { Flashcard, FlashcardList } from './types/flashcard';
import type { OrganizationData } from './types/organization';

vi.mock('./services/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/api')>(),
  createFlashcard: vi.fn(),
  deleteFlashcard: vi.fn(),
  getAiStatus: vi.fn(),
  getFlashcard: vi.fn(),
  getOrganization: vi.fn(),
  listFlashcards: vi.fn(),
  updateFlashcard: vi.fn(),
  updateFlashcardOrganization: vi.fn(),
}));

const green: Flashcard = {
  id: 3, term: '绿', pronunciation: 'lǜ', meaning: 'green',
  exampleSentence: null, exampleSentencePinyin: null, sentenceTranslation: null, notes: null,
  languageCode: 'zh-Hans', createdAt: '2026-12-15T00:00:02Z', updatedAt: '2026-12-15T00:00:02Z',
};
const tea: Flashcard = {
  ...green, id: 2, term: '茶', pronunciation: 'chá', meaning: 'tea',
  createdAt: '2026-12-15T00:00:01Z', updatedAt: '2026-12-15T00:00:01Z',
};
const water: Flashcard = {
  ...green, id: 1, term: '水', pronunciation: 'shuǐ', meaning: 'water',
  createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z',
};

const demoOrg: OrganizationData = {
  folders: [
    { id: 1, name: 'HSK 1' },
    { id: 2, name: 'Empty Folder' },
  ],
  decks: [
    { id: 10, name: 'Lesson 1', folderId: 1 },
    { id: 11, name: 'Lesson 2', folderId: 1 },
  ],
  categories: [
    { id: 20, name: 'Drinks' },
    { id: 21, name: 'Nouns' },
  ],
  assignments: [
    { flashcardId: 1, deckId: 10, categoryIds: [20, 21] },
    { flashcardId: 2, deckId: 11, categoryIds: [20] },
  ],
};

function show(initialEntries: string | Array<string | { pathname: string; search?: string; state?: unknown }>) {
  const entries = typeof initialEntries === 'string' ? [initialEntries] : initialEntries;
  render(<MemoryRouter initialEntries={entries}><App /></MemoryRouter>);
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
  vi.mocked(listFlashcards).mockImplementation(async (_signal, q) => {
    const items = [green, tea, water];
    if (!q) return { items, total: items.length };
    if (q === 'shui') return { items: [water], total: items.length };
    return { items: [], total: items.length };
  });
  vi.mocked(getOrganization).mockResolvedValue(demoOrg);
});

describe('Scoped Browse (US-18 / A36, A38)', () => {
  it('filters all scope types explicitly on submit, shows folder card counts, intersects search, and preserves independent clears', async () => {
    const user = show('/flashcards');
    expect(await screen.findByText('3 cards')).toBeInTheDocument();

    const scopeSelect = screen.getByLabelText('Group');
    expect(within(scopeSelect).getByRole('option', { name: 'HSK 1 (2)' })).toBeInTheDocument();
    expect(within(scopeSelect).getByRole('option', { name: 'Unfiled (1)' })).toBeInTheDocument();
    expect(within(scopeSelect).getByRole('option', { name: 'Lesson 1 · HSK 1 (1)' })).toBeInTheDocument();
    expect(within(scopeSelect).getByRole('option', { name: 'Drinks (2)' })).toBeInTheDocument();

    // Selecting without clicking Search / submitting does NOT auto-submit or change headings.
    await user.selectOptions(scopeSelect, 'category:20');
    expect(screen.getByText('3 cards')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: 'Search Hanzi, Pinyin, or English' }), 'shui');
    await user.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('1 of 2 cards in Drinks · 3 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '茶' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '绿' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study Drinks (2)' })).toHaveAttribute('href', '/study?scope=category:20');
    expect(screen.getByText(/Study Drinks \(2\) studies all cards in Drinks, not just search matches/)).toBeInTheDocument();

    // Clear search preserves scope (Drinks); All cards preserves search (shui).
    await user.click(screen.getByRole('link', { name: 'Clear search' }));
    expect(await screen.findByText('2 cards in Drinks · 3 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getAllByRole('heading', { level: 2 })).toHaveLength(2);

    // Filter Unfiled -> only 绿
    await user.selectOptions(screen.getByLabelText('Group'), 'unfiled');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('1 card in Unfiled · 3 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '绿' })).toBeInTheDocument();

    // Filter Folder HSK 1 -> 茶 & 水 once each
    await user.selectOptions(screen.getByLabelText('Group'), 'folder:1');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('2 cards in HSK 1 · 3 total')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study HSK 1 (2)' })).toBeInTheDocument();

    // Re-add search shui then click All cards -> clears scope while keeping q=shui
    await user.type(screen.getByRole('searchbox', { name: 'Search Hanzi, Pinyin, or English' }), 'shui');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('1 of 2 cards in HSK 1 · 3 total')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'All cards' }));
    expect(await screen.findByText('1 of 3 cards')).toBeInTheDocument();
    expect(screen.getByRole('searchbox', { name: 'Search Hanzi, Pinyin, or English' })).toHaveValue('shui');
  });

  it('refreshes both lists and returns to unfiltered /flashcards on delete, and keeps filter + focuses heading when moving card out of scope', async () => {
    const movedOrg: OrganizationData = {
      ...demoOrg,
      assignments: [
        { flashcardId: 1, deckId: 11, categoryIds: [20, 21] },
        { flashcardId: 2, deckId: 11, categoryIds: [20] },
      ],
    };
    vi.mocked(getOrganization).mockResolvedValueOnce(demoOrg).mockResolvedValue(movedOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({ flashcardId: 1, deckId: 11, categoryIds: [20, 21] });
    vi.mocked(deleteFlashcard).mockResolvedValueOnce(undefined);

    const user = show('/flashcards?scope=deck:10');
    expect(await screen.findByText('1 card in Lesson 1 · 3 total')).toBeInTheDocument();

    // Move 水 out of Lesson 1 to Lesson 2 -> keeps Lesson 1 filter, focuses My flashcards heading, announces move.
    await user.click(screen.getByRole('button', { name: 'Organize 水' }));
    await user.selectOptions(screen.getByLabelText('Deck'), '11');
    await user.click(screen.getByRole('button', { name: 'Save organization' }));
    expect(await screen.findByText('No cards in Lesson 1')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My flashcards' })).toHaveFocus();
    expect(screen.getByText('Organization updated. Moved out of Lesson 1.')).toBeInTheDocument();

    // Switch to All cards and delete 水 -> returns to unfiltered /flashcards and refreshes both flashcards and org.
    await user.click(screen.getByRole('link', { name: 'All cards' }));
    const deleteBtn = await screen.findByRole('button', { name: 'Delete 水' });
    await user.click(deleteBtn);
    await user.click(screen.getByRole('button', { name: 'Delete flashcard' }));
    expect(await screen.findByText('Flashcard deleted.')).toBeInTheDocument();
    expect(vi.mocked(listFlashcards).mock.calls.length).toBeGreaterThanOrEqual(2);
    expect(vi.mocked(getOrganization).mock.calls.length).toBeGreaterThanOrEqual(3);

    // Create and Edit from a scoped collection return to unfiltered /flashcards.
    vi.mocked(createFlashcard).mockResolvedValueOnce({ ...water, id: 99, term: '新', pronunciation: 'xīn', meaning: 'new' });
    vi.mocked(getFlashcard).mockResolvedValueOnce(water);
    vi.mocked(updateFlashcard).mockResolvedValueOnce(water);
    cleanup();
    const { unmount: unmountCreate } = render(<MemoryRouter initialEntries={['/flashcards?scope=deck:11']}><App /></MemoryRouter>);
    await user.click(await screen.findByRole('link', { name: 'New flashcard' }));
    await user.click(await screen.findByRole('button', { name: 'Save flashcard' }));
    expect(await screen.findByText('3 cards')).toBeInTheDocument();
    unmountCreate();

    render(<MemoryRouter initialEntries={['/flashcards?scope=deck:11']}><App /></MemoryRouter>);
    await user.click(await screen.findByRole('link', { name: 'Edit 茶' }));
    await user.click(await screen.findByRole('button', { name: 'Save changes' }));
    expect(await screen.findByText('3 cards')).toBeInTheDocument();
  });

  it('distinguishes invalid scopes, deleted scopes, org failures, and empty group vs no-match search even when total is 0', async () => {
    // 1. Invalid scope (?scope=all or ?scope=deck:01 or ?scope=) even when collection total === 0
    vi.mocked(listFlashcards).mockResolvedValue({ items: [], total: 0 });
    for (const url of ['/flashcards?scope=', '/flashcards?scope=all', '/flashcards?scope=deck:01', '/flashcards?scope=deck:1&scope=deck:2']) {
      const { unmount } = render(<MemoryRouter initialEntries={[url]}><App /></MemoryRouter>);
      expect(await screen.findByRole('alert')).toHaveTextContent("That group filter isn't valid.");
      expect(screen.queryByText('No flashcards yet')).not.toBeInTheDocument();
      unmount();
    }

    // 2. Deleted scope even when collection total === 0
    const { unmount: unmountMissing } = render(<MemoryRouter initialEntries={['/flashcards?scope=deck:999']}><App /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('That group is no longer in your collection.');
    expect(screen.queryByText('No flashcards yet')).not.toBeInTheDocument();
    unmountMissing();

    // 3. Organization failure on unfiltered keeps CRUD/search/Study all usable with retry; scoped org failure blocks before empty
    vi.mocked(listFlashcards).mockResolvedValue({ items: [water], total: 1 });
    vi.mocked(getOrganization).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(demoOrg);
    const userUnfiltered = show('/flashcards');
    expect(await screen.findByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study 1 card' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent("We couldn't load groups for organizing cards.");
    await userUnfiltered.click(screen.getByRole('button', { name: 'Retry groups' }));
    expect(await screen.findByLabelText('Group')).toBeInTheDocument();

    // Empty group vs search no-matches precedence when both scope & q are active
    vi.mocked(listFlashcards).mockResolvedValue({ items: [], total: 3 });
    show('/flashcards?scope=folder:2&q=nonexistent');
    expect(await screen.findByText('No cards in Empty Folder')).toBeInTheDocument();
    expect(screen.queryByText(/No matches for/)).not.toBeInTheDocument();
  });
});

describe('Scoped Study (US-19 / A37, A38)', () => {
  it('repairs a mismatched roster before starting a scoped session', async () => {
    const oldVersion = 'a'.repeat(64);
    const newVersion = 'b'.repeat(64);
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1, cardSetVersion: oldVersion })
      .mockResolvedValueOnce({ items: [tea, water], total: 2, cardSetVersion: newVersion });
    vi.mocked(getOrganization).mockResolvedValue({ ...demoOrg, cardSetVersion: newVersion, assignments: [
      { flashcardId: 1, deckId: 10, categoryIds: [] },
      { flashcardId: 2, deckId: 10, categoryIds: [] },
    ] });

    show('/study?scope=deck:10');
    expect(await screen.findByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2');
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(getOrganization).toHaveBeenCalledTimes(2);
  });
  it('never calls getOrganization on unfiltered /study (Study all) and preserves existing Study all behavior', async () => {
    const user = show('/study');
    expect(await screen.findByRole('heading', { name: 'Study' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3: 绿');
    expect(getOrganization).not.toHaveBeenCalled();

    // Also works when getOrganization would fail.
    vi.mocked(getOrganization).mockRejectedValue(new Error('org offline'));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3: 茶');
  });

  it('studies folder, deck, category, and unfiled groups in scope without q, keeps prompt Hanzi-only, and shuffles within scope', async () => {
    // 1. Study folder:1 (HSK 1 -> 茶 and 水, without calling listFlashcards with q)
    const user = show('/study?scope=folder:1');
    expect(await screen.findByRole('heading', { name: 'Study — HSK 1' })).toBeInTheDocument();
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal));
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2: 茶');
    const article = screen.getByRole('article');
    expect(article.textContent).not.toContain('HSK 1');
    expect(article.textContent).not.toContain('Drinks');
    expect(screen.queryByText('chá')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 of 2: 水');

    // Shuffle stays strictly within HSK 1 scope (only 茶 and 水, never 绿).
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      await user.click(screen.getByRole('button', { name: 'Shuffle' }));
      expect(screen.getByRole('status')).toHaveTextContent('1 of 2: 水. Shuffled.');
      await user.click(screen.getByRole('button', { name: 'Next' }));
      expect(screen.getByRole('status')).toHaveTextContent('2 of 2: 茶');
    } finally {
      random.mockRestore();
    }

    // 2. Study deck:10 (Lesson 1 -> 水 alone) & unfiled (绿 alone)
    cleanup();
    const { unmount } = render(<MemoryRouter initialEntries={['/study?scope=deck:10']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Study — Lesson 1' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 1: 水');
    unmount();

    render(<MemoryRouter initialEntries={['/study?scope=unfiled']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Study — Unfiled' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 1: 绿');
  });

  it('validates Back navigation state against /flashcards... and ignores unsafe returnTo targets', async () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={[{ pathname: '/study', search: '?scope=category:20', state: { returnTo: '/flashcards?scope=category:20&q=shui' } }]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Study — Drinks' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to my flashcards' }))
      .toHaveAttribute('href', '/flashcards?scope=category:20&q=shui');
    unmount();

    render(
      <MemoryRouter initialEntries={[{ pathname: '/study', search: '?scope=category:20', state: { returnTo: '//evil.example/flashcards' } }]}>
        <App />
      </MemoryRouter>,
    );
    expect(await screen.findByRole('heading', { name: 'Study — Drinks' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to my flashcards' }))
      .toHaveAttribute('href', '/flashcards?scope=category:20');
  });

  it('handles invalid scope, deleted scope, empty group, org read failure, and superseded reads cleanly', async () => {
    // 1. Invalid scope makes zero API calls and shows no 1 of 0.
    const invalid = render(<MemoryRouter initialEntries={['/study?scope=all']}><App /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent("That study group link isn't valid.");
    expect(screen.queryByText(/of 0/)).not.toBeInTheDocument();
    expect(listFlashcards).not.toHaveBeenCalled();
    expect(getOrganization).not.toHaveBeenCalled();
    invalid.unmount();

    // 2. Deleted group shows missing message rather than opening Study all.
    const missing = render(<MemoryRouter initialEntries={['/study?scope=deck:999']}><App /></MemoryRouter>);
    expect(await screen.findByRole('alert')).toHaveTextContent('This group is no longer in your collection.');
    missing.unmount();

    // 3. Empty group shows dedicated empty state with no 1 of 0 or Show answer.
    const emptyGroup = render(<MemoryRouter initialEntries={['/study?scope=folder:2']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'No cards in Empty Folder to study' })).toBeInTheDocument();
    expect(screen.queryByText(/of 0/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show answer' })).not.toBeInTheDocument();
    emptyGroup.unmount();

    // 4. Organization failure blocks scoped Study without opening Study all, and retries cleanly.
    let resolveSlow!: (list: FlashcardList) => void;
    vi.mocked(listFlashcards).mockReturnValueOnce(new Promise((resolve) => { resolveSlow = resolve; }));
    vi.mocked(getOrganization).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(demoOrg);
    const user = show('/study?scope=category:20');
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load this study group.");
    await act(async () => resolveSlow({ items: [green, tea, water], total: 3 }));
    expect(screen.queryByRole('button', { name: 'Show answer' })).not.toBeInTheDocument();

    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [green, tea, water], total: 3 });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Study — Drinks' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('1 of 2: 茶');
  });

  it('A42: renders Unnamed fallback labels across Browse Group selector, card tags, inline Organize panel, scoped count, Study link, and /study headings', async () => {
    const unicodeOrg: OrganizationData = {
      folders: [
        { id: 1, name: '\u00A0' },
        { id: 2, name: '\u3000' },
      ],
      decks: [
        { id: 10, name: '\u202F', folderId: 1 },
      ],
      categories: [
        { id: 20, name: '\uFEFF' },
      ],
      assignments: [
        { flashcardId: 1, deckId: 10, categoryIds: [20] },
      ],
    };
    vi.mocked(getOrganization).mockResolvedValue(unicodeOrg);

    const user = show('/flashcards');
    expect(await screen.findByText('3 cards')).toBeInTheDocument();

    const scopeSelect = screen.getByLabelText('Group');
    expect(within(scopeSelect).getByRole('option', { name: 'Unnamed folder #1 (1)' })).toBeInTheDocument();
    expect(within(scopeSelect).getByRole('option', { name: 'Unnamed deck #10 · Unnamed folder #1 (1)' })).toBeInTheDocument();
    expect(within(scopeSelect).getByRole('option', { name: 'Unnamed category #20 (1)' })).toBeInTheDocument();

    const waterCard = screen.getByRole('heading', { name: '水' }).closest('li')!;
    expect(within(waterCard).getByText('Deck: Unnamed deck #10 · Unnamed folder #1')).toBeInTheDocument();
    expect(within(waterCard).getByText('Unnamed category #20')).toBeInTheDocument();

    await user.click(within(waterCard).getByRole('button', { name: 'Organize 水' }));
    expect(within(within(waterCard).getByLabelText('Deck')).getByRole('option', { name: 'Unnamed deck #10 · Unnamed folder #1' })).toBeInTheDocument();
    expect(within(waterCard).getByLabelText('Unnamed category #20')).toBeInTheDocument();

    await user.selectOptions(scopeSelect, 'deck:10');
    await user.click(screen.getByRole('button', { name: 'Search' }));
    expect(await screen.findByText('1 card in Unnamed deck #10 · 3 total')).toBeInTheDocument();
    const studyDeckLink = screen.getByRole('link', { name: 'Study Unnamed deck #10 (1)' });
    expect(studyDeckLink).toHaveAttribute('href', '/study?scope=deck:10');

    await user.click(studyDeckLink);
    expect(await screen.findByRole('heading', { name: 'Study — Unnamed deck #10' })).toBeInTheDocument();

    cleanup();
    render(<MemoryRouter initialEntries={['/study?scope=folder:1']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Study — Unnamed folder #1' })).toBeInTheDocument();

    cleanup();
    render(<MemoryRouter initialEntries={['/study?scope=category:20']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'Study — Unnamed category #20' })).toBeInTheDocument();

    cleanup();
    render(<MemoryRouter initialEntries={['/study?scope=folder:2']}><App /></MemoryRouter>);
    expect(await screen.findByRole('heading', { name: 'No cards in Unnamed folder #2 to study' })).toBeInTheDocument();
  });
});
