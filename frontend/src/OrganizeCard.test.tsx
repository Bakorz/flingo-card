import { render, screen, within } from '@testing-library/react';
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
import type { Flashcard } from './types/flashcard';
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

function showCollection() {
  render(<MemoryRouter initialEntries={['/flashcards']}><App /></MemoryRouter>);
  return userEvent.setup();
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
    expect(within(waterCard).getByText('Deck: Lesson 2 · HSK 1')).toBeInTheDocument();
    expect(within(waterCard).getByText('Nouns')).toBeInTheDocument();
    expect(organizeWater).toHaveFocus();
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
