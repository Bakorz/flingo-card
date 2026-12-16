import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import {
  ApiError,
  UnconfirmedWriteError,
  getAiStatus,
  getOrganization,
  listFlashcards,
  updateFlashcardOrganization,
} from './services/api';
import type { Flashcard, FlashcardList } from './types/flashcard';
import type { OrganizationData } from './types/organization';

vi.mock('./services/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/api')>(),
  getAiStatus: vi.fn(),
  getOrganization: vi.fn(),
  listFlashcards: vi.fn(),
  updateFlashcardOrganization: vi.fn(),
}));

const water: Flashcard = {
  id: 1, term: '水', pronunciation: 'shuǐ', meaning: 'water',
  exampleSentence: '我喝水。', exampleSentencePinyin: 'Wǒ hē shuǐ.',
  sentenceTranslation: 'I drink water.', notes: null,
  languageCode: 'zh-Hans', createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z',
};

const green: Flashcard = {
  ...water, id: 2, term: '绿', pronunciation: 'lǜ', meaning: 'green',
  exampleSentence: null, exampleSentencePinyin: null, sentenceTranslation: null,
};

const tea: Flashcard = {
  ...green, id: 3, term: '茶', pronunciation: 'chá', meaning: 'tea',
};

const baseOrg: OrganizationData = {
  folders: [{ id: 1, name: 'HSK 1' }],
  decks: [
    { id: 10, name: 'Lesson 1', folderId: 1 },
    { id: 11, name: 'Lesson 2', folderId: 1 },
  ],
  categories: [
    { id: 20, name: 'Drinks' },
    { id: 21, name: 'Nouns' },
  ],
  assignments: [
    { flashcardId: 1, deckId: 10, categoryIds: [20] },
  ],
};

function showCollection(path = '/flashcards') {
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
  return userEvent.setup();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
  vi.mocked(listFlashcards).mockResolvedValue({ items: [green, water], total: 2 });
  vi.mocked(getOrganization).mockResolvedValue(baseOrg);
});

describe('Inline card organization (US-17 / A34–A35)', () => {
  it('displays saved group names without disturbing Details <dl>, keeps panels mutually exclusive, and returns focus cleanly', async () => {
    const user = showCollection();
    const waterHeading = await screen.findByRole('heading', { name: '水' });
    const waterCard = waterHeading.closest('li')!;

    expect(within(waterCard).getByText('Deck: Lesson 1 · HSK 1')).toBeInTheDocument();
    expect(within(waterCard).getByText('Drinks')).toBeInTheDocument();
    await user.click(within(waterCard).getByText('Details'));
    expect([...waterCard.querySelectorAll('dd')].map((el) => el.textContent)).toEqual([
      water.exampleSentence,
      water.exampleSentencePinyin,
      water.sentenceTranslation,
    ]);

    const organizeWater = within(waterCard).getByRole('button', { name: 'Organize 水' });
    await user.click(organizeWater);
    const deckSelect = within(waterCard).getByLabelText('Deck');
    expect(deckSelect).toHaveFocus();
    expect(deckSelect).toHaveValue('10');

    // Opening Delete on another card closes Organize cleanly.
    await user.click(screen.getByRole('button', { name: 'Delete 绿' }));
    expect(within(waterCard).queryByLabelText('Deck')).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Delete 绿?' })).toBeVisible();

    // Opening Organize on 水 closes Delete on 绿; Escape cancels and returns focus to Organize 水.
    await user.click(organizeWater);
    expect(screen.queryByRole('group', { name: 'Delete 绿?' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(organizeWater).toHaveFocus();
    expect(within(waterCard).queryByLabelText('Deck')).not.toBeInTheDocument();
    expect(updateFlashcardOrganization).not.toHaveBeenCalled();
  });

  it('saves deck and category selections once and returns focus to Organize button when card stays in view', async () => {
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 11,
      categoryIds: [20, 21],
    });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(baseOrg)
      .mockResolvedValueOnce({
        ...baseOrg,
        assignments: [{ flashcardId: 1, deckId: 11, categoryIds: [20, 21] }],
      });

    const user = showCollection();
    const waterCard = (await screen.findByRole('heading', { name: '水' })).closest('li')!;
    const organizeWater = within(waterCard).getByRole('button', { name: 'Organize 水' });
    await user.click(organizeWater);

    await user.selectOptions(within(waterCard).getByLabelText('Deck'), '11');
    await user.click(within(waterCard).getByLabelText('Nouns'));
    await user.click(within(waterCard).getByRole('button', { name: 'Save organization' }));

    expect(updateFlashcardOrganization).toHaveBeenCalledExactlyOnceWith(1, {
      deckId: 11,
      categoryIds: [20, 21],
    });
    expect(await screen.findByText('Organization updated.')).toBeInTheDocument();
    expect(await screen.findByText('Deck: Lesson 2 · HSK 1')).toBeInTheDocument();
    const refreshedWaterCard = screen.getByRole('heading', { name: '水' }).closest('li')!;
    expect(within(refreshedWaterCard).getByText('Nouns')).toBeInTheDocument();
    expect(within(refreshedWaterCard).getByRole('button', { name: 'Organize 水' })).toHaveFocus();
  });

  it('preserves user choices on rejection and offers read-only refresh without replay on unconfirmed or stale writes', async () => {
    vi.mocked(updateFlashcardOrganization)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Failed'))
      .mockRejectedValueOnce(new UnconfirmedWriteError());

    const user = showCollection();
    const waterCard = (await screen.findByRole('heading', { name: '水' })).closest('li')!;
    await user.click(within(waterCard).getByRole('button', { name: 'Organize 水' }));

    const deckSelect = within(waterCard).getByLabelText('Deck');
    const nounsBox = within(waterCard).getByLabelText('Nouns');
    await user.selectOptions(deckSelect, '11');
    await user.click(nounsBox);
    await user.click(within(waterCard).getByRole('button', { name: 'Save organization' }));

    expect(await within(waterCard).findByRole('alert')).toHaveTextContent("We couldn't save the organization. Try again.");
    expect(deckSelect).toHaveValue('11');
    expect(nounsBox).toBeChecked();

    await user.click(within(waterCard).getByRole('button', { name: 'Save organization' }));
    expect(await within(waterCard).findByRole('alert')).toHaveTextContent("We couldn't confirm saving this organization.");
    expect(deckSelect).toHaveValue('11');
    expect(nounsBox).toBeChecked();

    const refreshBtn = within(waterCard).getByRole('button', { name: 'Refresh collection' });
    expect(refreshBtn).toHaveFocus();
    await user.click(refreshBtn);
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(2);
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(getOrganization).toHaveBeenCalledTimes(2);
  });
});

describe('Paired post-save refresh and race safety (A45–A47 / BUG-03)', () => {
  it('A45: refreshes both listFlashcards (preserving q) and getOrganization after 200 PUT so concurrent changes appear without reload', async () => {
    const initialOrg: OrganizationData = {
      ...baseOrg,
      assignments: [{ flashcardId: 1, deckId: 10, categoryIds: [] }],
    };
    const twoClientOrg: OrganizationData = {
      ...baseOrg,
      assignments: [
        { flashcardId: 1, deckId: 10, categoryIds: [20] },
        { flashcardId: 3, deckId: 10, categoryIds: [] },
      ],
    };

    // 1. Lesson 1 scoped view without search query: another client adds 茶 to Lesson 1.
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValueOnce({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockResolvedValueOnce(twoClientOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20],
    });

    const user = showCollection('/flashcards?scope=deck:10');
    expect(await screen.findByText('1 card in Lesson 1 · 1 total')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Organize 水' }));
    await user.click(screen.getByLabelText('Drinks'));
    await user.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByText('2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study Lesson 1 (2)' })).toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), '');
    expect(getOrganization).toHaveBeenCalledTimes(2);

    // 2. Repeat with q=shui active: preserves q=shui on post-save listFlashcards while updating scope & total counts.
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValueOnce({ items: [water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockResolvedValueOnce(twoClientOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20],
    });

    const filteredUser = showCollection('/flashcards?scope=deck:10&q=shui');
    expect(await screen.findByText('1 of 1 card in Lesson 1 · 1 total')).toBeInTheDocument();
    await filteredUser.click(screen.getByRole('button', { name: 'Organize 水' }));
    await filteredUser.click(screen.getByLabelText('Drinks'));
    await filteredUser.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByText('1 of 2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '茶' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study Lesson 1 (2)' })).toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'shui');
    expect(getOrganization).toHaveBeenCalledTimes(2);

    // 3. Unfiltered /flashcards view also shows concurrent additions and updated group counts without reloading.
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    const unfiledInitialOrg: OrganizationData = {
      ...baseOrg,
      assignments: [],
    };
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValueOnce({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(unfiledInitialOrg)
      .mockResolvedValueOnce(twoClientOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [],
    });

    const unfilteredUser = showCollection('/flashcards');
    expect(await screen.findByText('1 card')).toBeInTheDocument();
    await unfilteredUser.click(screen.getByRole('button', { name: 'Organize 水' }));
    await unfilteredUser.selectOptions(screen.getByLabelText('Deck'), '10');
    await unfilteredUser.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByText('2 cards')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study all 2' })).toBeInTheDocument();
    expect(within(screen.getByLabelText('Group')).getByRole('option', { name: 'Lesson 1 · HSK 1 (2)' })).toBeInTheDocument();
  });

  it('A46: prevents mixed counts or false empty states when one read lags, ignores superseded reads, and defers focus until both settle', async () => {
    const initialOrg: OrganizationData = {
      ...baseOrg,
      assignments: [{ flashcardId: 1, deckId: 10, categoryIds: [] }],
    };
    const twoClientOrg: OrganizationData = {
      ...baseOrg,
      assignments: [
        { flashcardId: 1, deckId: 10, categoryIds: [20] },
        { flashcardId: 3, deckId: 10, categoryIds: [] },
      ],
    };

    // 1. Delayed listFlashcards (org finishes first)
    const delayedList = deferred<FlashcardList>();
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockReturnValueOnce(delayedList.promise);
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockResolvedValueOnce(twoClientOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20],
    });

    const user = showCollection('/flashcards?scope=deck:10');
    expect(await screen.findByText('1 card in Lesson 1 · 1 total')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Organize 水' }));
    await user.click(screen.getByLabelText('Drinks'));
    await user.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByText('Organization updated.')).toBeInTheDocument();
    expect(screen.getByText('Loading flashcards…')).toBeInTheDocument();
    expect(screen.queryByText('2 cards in Lesson 1 · 1 total')).not.toBeInTheDocument();
    expect(screen.queryByText('No cards in Lesson 1')).not.toBeInTheDocument();
    expect(within(screen.getByLabelText('Group')).queryByRole('option', { name: /Lesson 1 · HSK 1 \(/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Organize 水' })).not.toBeInTheDocument();

    await act(async () => {
      delayedList.resolve({ items: [tea, water], total: 2 });
    });
    expect(await screen.findByText('2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Organize 水' })).toHaveFocus();

    // 2. Delayed getOrganization (list finishes first)
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    const delayedOrg = deferred<OrganizationData>();
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValueOnce({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockReturnValueOnce(delayedOrg.promise);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20],
    });

    const user2 = showCollection('/flashcards?scope=deck:10');
    expect(await screen.findByText('1 card in Lesson 1 · 1 total')).toBeInTheDocument();
    await user2.click(screen.getByRole('button', { name: 'Organize 水' }));
    await user2.click(screen.getByLabelText('Drinks'));
    await user2.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByText('Organization updated.')).toBeInTheDocument();
    expect(screen.getByText('Loading flashcards…')).toBeInTheDocument();
    expect(screen.queryByText(/1 card in Lesson 1/)).not.toBeInTheDocument();
    expect(screen.queryByText('No cards in Lesson 1')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Group')).toBeInTheDocument();
    expect(within(screen.getByLabelText('Group')).queryByRole('option', { name: /Lesson 1 · HSK 1 \(/ })).not.toBeInTheDocument();

    await act(async () => {
      delayedOrg.resolve(twoClientOrg);
    });
    expect(await screen.findByText('2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Organize 水' })).toHaveFocus();

    // 3. Moving out of scope defers focus to My flashcards heading only after both reads settle
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    const moveList = deferred<FlashcardList>();
    const movedOrg: OrganizationData = {
      ...baseOrg,
      assignments: [{ flashcardId: 1, deckId: 11, categoryIds: [20] }],
    };
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockReturnValueOnce(moveList.promise);
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockResolvedValueOnce(movedOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 11,
      categoryIds: [20],
    });

    const user3 = showCollection('/flashcards?scope=deck:10');
    await user3.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user3.selectOptions(screen.getByLabelText('Deck'), '11');
    await user3.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByText('Organization updated.')).toBeInTheDocument();
    expect(screen.getByText('Loading flashcards…')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My flashcards' })).not.toHaveFocus();

    await act(async () => {
      moveList.resolve({ items: [water], total: 1 });
    });
    expect(await screen.findByText('No cards in Lesson 1')).toBeInTheDocument();
    expect(screen.getByText('Organization updated. Moved out of Lesson 1.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My flashcards' })).toHaveFocus();

    // 4. Changing query or scope while reads are in flight ignores superseded responses
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    const staleList = deferred<FlashcardList>();
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockReturnValueOnce(staleList.promise)
      .mockResolvedValueOnce({ items: [water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockResolvedValueOnce(twoClientOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20],
    });

    const user4 = showCollection('/flashcards?scope=deck:10');
    await user4.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user4.click(screen.getByRole('button', { name: 'Save organization' }));
    expect(await screen.findByText('Organization updated.')).toBeInTheDocument();

    await user4.type(screen.getByRole('searchbox', { name: 'Search Hanzi, Pinyin, or English' }), 'shui');
    await user4.click(screen.getByRole('button', { name: 'Search' }));

    expect(await screen.findByText('1 of 2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.queryByText('Organization updated.')).not.toBeInTheDocument();

    await act(async () => {
      staleList.resolve({ items: [green, tea, water], total: 3 });
    });
    expect(screen.queryByRole('heading', { name: '绿' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '茶' })).not.toBeInTheDocument();
    expect(screen.getByText('1 of 2 cards in Lesson 1 · 2 total')).toBeInTheDocument();

    // 5. Clicking All cards while post-save reads are in flight ignores superseded org response and clears postSaveRefresh
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    const staleOrg = deferred<OrganizationData>();
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValueOnce({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(initialOrg)
      .mockReturnValueOnce(staleOrg.promise);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20],
    });

    const user5 = showCollection('/flashcards?scope=deck:10');
    await user5.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user5.click(screen.getByRole('button', { name: 'Save organization' }));
    expect(await screen.findByText('Organization updated.')).toBeInTheDocument();
    await user5.click(screen.getByRole('link', { name: 'All cards' }));
    expect(await screen.findByText('2 cards')).toBeInTheDocument();
    expect(screen.queryByText('Organization updated.')).not.toBeInTheDocument();
    await act(async () => {
      staleOrg.resolve(twoClientOrg);
    });
    expect(screen.getByText('2 cards')).toBeInTheDocument();
    expect(screen.queryByText(/Moved out of/)).not.toBeInTheDocument();
  });

  it.each(['delayed', 'failed'] as const)('BUG-04: reconciles a %s organization read after another client adds a card', async (scenario) => {
    const oldVersion = 'a'.repeat(64);
    const newVersion = 'b'.repeat(64);
    const initialOrg = { ...baseOrg, cardSetVersion: oldVersion };
    const concurrentOrg = { ...baseOrg, cardSetVersion: newVersion, assignments: [
      { flashcardId: 1, deckId: 10, categoryIds: [20, 21] },
      { flashcardId: 3, deckId: 10, categoryIds: [] },
    ] };
    const oldList = { items: [water], total: 1, cardSetVersion: oldVersion };
    const delayedOrg = deferred<OrganizationData>();
    const freshList = deferred<FlashcardList>();
    vi.mocked(listFlashcards).mockResolvedValueOnce(oldList).mockResolvedValueOnce(oldList)
      .mockReturnValueOnce(freshList.promise);
    vi.mocked(getOrganization).mockResolvedValueOnce(initialOrg);
    if (scenario === 'delayed') vi.mocked(getOrganization).mockReturnValueOnce(delayedOrg.promise);
    else vi.mocked(getOrganization).mockRejectedValueOnce(new Error('organization unavailable'));
    vi.mocked(getOrganization).mockResolvedValueOnce(concurrentOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce(concurrentOrg.assignments[0]!);

    const user = showCollection('/flashcards?scope=deck:10&q=shui');
    await user.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user.click(screen.getByLabelText('Nouns'));
    await user.click(screen.getByRole('button', { name: 'Save organization' }));
    await screen.findByText('Organization updated.');

    if (scenario === 'delayed') {
      await act(async () => delayedOrg.resolve(concurrentOrg));
    } else {
      expect(await screen.findByRole('alert')).toHaveTextContent("Organization saved. We couldn't refresh your groups for this view.");
      await user.click(screen.getByRole('button', { name: 'Try again' }));
    }

    expect(screen.getByText('Loading flashcards…')).toBeInTheDocument();
    expect(screen.queryByText('1 of 2 cards in Lesson 1 · 1 total')).not.toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(3);
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'shui');
    expect(getOrganization).toHaveBeenCalledTimes(3);
    await act(async () => freshList.resolve({ items: [water], total: 2, cardSetVersion: newVersion }));
    expect(await screen.findByText('1 of 2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study Lesson 1 (2)' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Organize 水' })).toHaveFocus();
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(1);
  });

  it('BUG-04: bounds automatic recovery, even when an equal-size roster changed', async () => {
    const oldVersion = 'a'.repeat(64);
    const newVersion = 'b'.repeat(64);
    const oldList = { items: [water], total: 1, cardSetVersion: oldVersion };
    const newOrg = { ...baseOrg, cardSetVersion: newVersion,
      assignments: [{ flashcardId: 3, deckId: 10, categoryIds: [] }] };
    vi.mocked(listFlashcards).mockResolvedValue(oldList);
    vi.mocked(getOrganization).mockResolvedValue(newOrg)
      .mockResolvedValueOnce({ ...baseOrg, cardSetVersion: oldVersion });
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce(baseOrg.assignments[0]!);

    const user = showCollection('/flashcards?scope=deck:10');
    await user.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user.click(screen.getByRole('button', { name: 'Save organization' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your collection changed while loading.');
    expect(screen.getByText('Organization updated.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '水' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'No cards in Lesson 1' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Study Lesson 1 (1)' })).not.toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(3);
    expect(getOrganization).toHaveBeenCalledTimes(3);

    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [tea], total: 1, cardSetVersion: newVersion });
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(4);
    expect(getOrganization).toHaveBeenCalledTimes(4);
  });

  it('BUG-04: keeps unfiltered manual actions usable while a roster mismatch persists', async () => {
    const oldVersion = 'a'.repeat(64);
    const newVersion = 'b'.repeat(64);
    vi.mocked(listFlashcards).mockResolvedValue({ items: [water, green], total: 2, cardSetVersion: oldVersion });
    vi.mocked(getOrganization).mockResolvedValue({ ...baseOrg, cardSetVersion: newVersion });

    const user = showCollection('/flashcards');
    expect(await screen.findByRole('alert')).toHaveTextContent('Your collection changed while loading.');
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New flashcard' })).toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(getOrganization).toHaveBeenCalledTimes(2);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('2 cards')).toBeInTheDocument();
    // An explicit retry gets one fresh paired attempt and one automatic reconciliation attempt.
    expect(listFlashcards).toHaveBeenCalledTimes(4);
    expect(getOrganization).toHaveBeenCalledTimes(4);
  });

  it('A47: keeps save confirmation separate from post-save refresh failures and retries both reads without extra PUTs', async () => {
    const savedOrg: OrganizationData = {
      ...baseOrg,
      assignments: [
        { flashcardId: 1, deckId: 10, categoryIds: [20, 21] },
        { flashcardId: 3, deckId: 10, categoryIds: [] },
      ],
    };

    // 1. Failing listFlashcards after 200 PUT
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockRejectedValueOnce(new Error('list offline'))
      .mockResolvedValue({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(baseOrg)
      .mockResolvedValue(savedOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20, 21],
    });

    const user = showCollection('/flashcards?scope=deck:10');
    await user.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user.click(screen.getByLabelText('Nouns'));
    await user.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Organization saved. We couldn't refresh your cards.");
    expect(screen.getByText('Organization updated.')).toBeInTheDocument();
    expect(screen.queryByText('No flashcards yet')).not.toBeInTheDocument();
    expect(screen.queryByText("We couldn't save the organization. Try again.")).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'My flashcards' })).toHaveFocus();

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(3);
    expect(getOrganization).toHaveBeenCalledTimes(3);

    // 2. Failing getOrganization keeps refreshed cards and Study all usable. Retry groups re-pairs both reads.
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValue({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(baseOrg)
      .mockRejectedValueOnce(new Error('org offline'))
      .mockResolvedValue(savedOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20, 21],
    });

    const user2 = showCollection('/flashcards');
    await user2.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user2.click(screen.getByLabelText('Nouns'));
    await user2.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Organization saved. We couldn't refresh your groups.");
    expect(screen.getByText('Organization updated.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study all 2' })).toBeInTheDocument();

    await user2.click(screen.getByRole('button', { name: 'Retry groups' }));
    expect(await screen.findByLabelText('Group')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(3);
    expect(getOrganization).toHaveBeenCalledTimes(3);

    // 3. Failing getOrganization on scoped view does NOT fall back to all cards and Try again retries cleanly
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValue({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(baseOrg)
      .mockRejectedValueOnce(new Error('org offline'))
      .mockResolvedValue(savedOrg);
    vi.mocked(updateFlashcardOrganization).mockResolvedValueOnce({
      flashcardId: 1,
      deckId: 10,
      categoryIds: [20, 21],
    });

    const user3 = showCollection('/flashcards?scope=deck:10');
    await user3.click(await screen.findByRole('button', { name: 'Organize 水' }));
    await user3.click(screen.getByLabelText('Nouns'));
    await user3.click(screen.getByRole('button', { name: 'Save organization' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Organization saved. We couldn't refresh your groups for this view.");
    expect(screen.getByText('Organization updated.')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '茶' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '水' })).not.toBeInTheDocument();

    await user3.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '茶' })).toBeInTheDocument();
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(3);
    expect(getOrganization).toHaveBeenCalledTimes(3);

    // 4. Dropped PUT (UnconfirmedWriteError) keeps selections and Refresh collection inside the panel cleanly
    cleanup();
    vi.resetAllMocks();
    vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
    vi.mocked(listFlashcards)
      .mockResolvedValueOnce({ items: [water], total: 1 })
      .mockResolvedValue({ items: [tea, water], total: 2 });
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(baseOrg)
      .mockResolvedValue(savedOrg);
    vi.mocked(updateFlashcardOrganization).mockRejectedValueOnce(new UnconfirmedWriteError());

    const user4 = showCollection('/flashcards?scope=deck:10');
    const waterCard = (await screen.findByRole('heading', { name: '水' })).closest('li')!;
    await user4.click(within(waterCard).getByRole('button', { name: 'Organize 水' }));
    const deckSelect = within(waterCard).getByLabelText('Deck');
    const nounsBox = within(waterCard).getByLabelText('Nouns');
    await user4.selectOptions(deckSelect, '11');
    await user4.click(nounsBox);
    await user4.click(within(waterCard).getByRole('button', { name: 'Save organization' }));

    expect(await within(waterCard).findByRole('alert')).toHaveTextContent("We couldn't confirm saving this organization.");
    expect(deckSelect).toHaveValue('11');
    expect(nounsBox).toBeChecked();
    expect(screen.queryByText('Organization updated.')).not.toBeInTheDocument();
    const refreshBtn = within(waterCard).getByRole('button', { name: 'Refresh collection' });
    expect(refreshBtn).toHaveFocus();
    await user4.click(refreshBtn);
    expect(await screen.findByText('2 cards in Lesson 1 · 2 total')).toBeInTheDocument();
    expect(updateFlashcardOrganization).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(getOrganization).toHaveBeenCalledTimes(2);
  });
});
