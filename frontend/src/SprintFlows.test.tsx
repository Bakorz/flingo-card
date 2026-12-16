import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiError, UnconfirmedWriteError, createFlashcard, deleteFlashcard, getAiStatus, getFlashcard, getOrganization, listFlashcards, updateFlashcard } from './services/api';
import type { Flashcard } from './types/flashcard';

vi.mock('./services/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/api')>(),
  createFlashcard: vi.fn(), deleteFlashcard: vi.fn(), getAiStatus: vi.fn(), getFlashcard: vi.fn(),
  getOrganization: vi.fn(), listFlashcards: vi.fn(), updateFlashcard: vi.fn(),
}));

const sentencePinyin = 'Wǒ měitiān xuéxí Zhōngwén.';
const study: Flashcard = {
  id: 1, term: '学习', pronunciation: 'xuéxí', meaning: 'to study',
  exampleSentence: '我每天学习中文。', exampleSentencePinyin: sentencePinyin,
  sentenceTranslation: 'I study Chinese every day.', notes: 'Also means “to learn.”',
  languageCode: 'zh-Hans', createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z',
};
const water: Flashcard = {
  ...study, id: 2, term: '水', pronunciation: 'shuǐ', meaning: 'water', notes: null,
  exampleSentence: null, exampleSentencePinyin: null, sentenceTranslation: null,
};
const green: Flashcard = { ...water, id: 3, term: '绿', pronunciation: 'lǜ', meaning: 'green' };
const empty = { items: [], total: 0 };

function show(path: string) {
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
  vi.mocked(getOrganization).mockResolvedValue({ folders: [], decks: [], categories: [], assignments: [] });
  vi.mocked(listFlashcards).mockResolvedValue({ items: [green, water, study], total: 3 });
  vi.mocked(getFlashcard).mockResolvedValue(study);
});

describe('collection search', () => {
  const searchbox = () => screen.getByRole('searchbox', { name: 'Search Hanzi, Pinyin, or English' });
  const search = () => screen.getByRole('button', { name: 'Search' });

  it('submits only on Enter or Search, retains focus, and clears back to the full deck', async () => {
    vi.mocked(listFlashcards).mockImplementation(async (_signal, q) => q
      ? { items: q === 'xuexi' ? [study] : [], total: 3 }
      : { items: [green, water, study], total: 3 });
    const user = show('/flashcards');
    await screen.findByText('3 cards');
    const input = searchbox();
    await user.type(input, ' xuexi ');
    expect(listFlashcards).toHaveBeenCalledTimes(1);
    await user.keyboard('{Enter}');
    expect(await screen.findByText('1 of 3 cards')).toBeVisible();
    expect(input).toHaveValue('xuexi');
    expect(input).toHaveFocus();
    expect(screen.queryByRole('heading', { name: '绿' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Study all 3' })).toBeVisible();
    await user.clear(input);
    await user.type(input, '%_');
    await user.click(search());
    expect(await screen.findByText('No matches for “%_”.')).toBeVisible();
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), '%_');
    await user.click(screen.getByRole('link', { name: 'Clear search' }));
    expect(await screen.findByText('3 cards')).toBeVisible();
    expect(input).toHaveValue('');
    expect(input).toHaveFocus();
  });

  it('discards late results from an older search and retries the current query', async () => {
    let resolveOld!: (data: { items: Flashcard[]; total: number }) => void;
    vi.mocked(listFlashcards).mockReturnValueOnce(new Promise((resolve) => { resolveOld = resolve; }))
      .mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce({ items: [green], total: 3 });
    const user = show('/flashcards?q=%E5%AD%A6');
    const input = searchbox();
    expect(input).toHaveValue('学');
    await user.clear(input);
    await user.type(input, 'lu{Enter}');
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your flashcards.");
    expect(vi.mocked(listFlashcards).mock.calls[0]?.[0]?.aborted).toBe(true);
    await act(async () => resolveOld({ items: [study], total: 3 }));
    expect(screen.queryByRole('heading', { name: '学习' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: '绿' })).toBeVisible();
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), 'lu');
  });

  it.each(['create', 'edit', 'delete'])('clears the active query after a successful %s', async (action) => {
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [study], total: 3 });
    vi.mocked(createFlashcard).mockResolvedValue(study);
    vi.mocked(updateFlashcard).mockResolvedValue(study);
    vi.mocked(deleteFlashcard).mockResolvedValue(undefined);
    const user = show('/flashcards?q=xuexi');
    await screen.findByText('1 of 3 cards');
    if (action === 'delete') {
      await user.click(screen.getByRole('button', { name: 'Delete 学习' }));
      await user.click(screen.getByRole('button', { name: 'Delete flashcard' }));
    } else {
      await user.click(screen.getByRole('link', { name: action === 'create' ? 'New flashcard' : 'Edit 学习' }));
      await user.click(await screen.findByRole('button', { name: action === 'create' ? 'Save flashcard' : 'Save changes' }));
    }
    expect(await screen.findByText('3 cards')).toBeVisible();
    expect(searchbox()).toHaveValue('');
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), '');
  });
});

describe('edit a flashcard', () => {
  it('prefills all seven fields and cancels without writing', async () => {
    const user = show('/flashcards');
    await user.click(await screen.findByRole('link', { name: 'Edit 学习' }));
    expect(await screen.findByRole('textbox', { name: 'Hanzi' })).toHaveValue('学习');
    const fields = screen.getAllByRole('textbox');
    expect(fields.map((field) => (field as HTMLInputElement).value)).toEqual([
      study.term, study.pronunciation, study.meaning, study.exampleSentence, study.exampleSentencePinyin, study.sentenceTranslation, study.notes,
    ]);
    await user.clear(screen.getByRole('textbox', { name: 'Example sentence Pinyin' }));
    await user.click(screen.getByRole('link', { name: 'Cancel' }));
    expect(await screen.findByRole('heading', { name: 'My flashcards' })).toBeInTheDocument();
    expect(updateFlashcard).not.toHaveBeenCalled();
    expect(createFlashcard).not.toHaveBeenCalled();
  });

  it('clears only example Pinyin and announces a successful update independently of the list', async () => {
    vi.mocked(updateFlashcard).mockResolvedValue({ ...study, exampleSentencePinyin: null });
    vi.mocked(listFlashcards).mockRejectedValue(new Error('offline'));
    const user = show('/flashcards/1/edit');
    const field = await screen.findByRole('textbox', { name: 'Example sentence Pinyin' });
    await user.clear(field);
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    expect(updateFlashcard).toHaveBeenCalledExactlyOnceWith('1', expect.objectContaining({
      exampleSentence: study.exampleSentence, exampleSentencePinyin: '', sentenceTranslation: study.sentenceTranslation,
    }));
    expect(await screen.findByText('Changes saved.')).toBeInTheDocument();
    expect(await screen.findByText("We couldn't load your flashcards.")).toBeInTheDocument();
  });

  it.each(['abc', '999'])('does not open a create form for %s', async (id) => {
    vi.mocked(getFlashcard).mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not found'));
    show(`/flashcards/${id}/edit`);
    expect(await screen.findByRole('alert')).toHaveTextContent('This card is no longer in your collection.');
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Back to my flashcards' })).toBeInTheDocument();
    expect(getFlashcard).toHaveBeenCalledTimes(id === 'abc' ? 0 : 1);
  });

  it('retries a failed read and keeps the draft if the card goes missing during save', async () => {
    vi.mocked(getFlashcard).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(updateFlashcard).mockRejectedValue(new ApiError(404, 'NOT_FOUND', 'Not found'));
    const user = show('/flashcards/1/edit');
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load this flashcard.");
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    const notes = await screen.findByRole('textbox', { name: 'Notes' });
    await user.type(notes, ' New draft');
    await user.click(screen.getByRole('button', { name: 'Save changes' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent('This card is no longer in your collection.'));
    expect(notes).toHaveValue(`${study.notes} New draft`);
    expect(screen.queryByText('Changes saved.')).not.toBeInTheDocument();
  });
});

describe('delete a flashcard', () => {
  it('confirms only one card at a time and restores focus on Escape or Cancel', async () => {
    const user = show('/flashcards');
    const first = await screen.findByRole('button', { name: 'Delete 绿' });
    const second = screen.getByRole('button', { name: 'Delete 学习' });
    await user.click(first);
    expect(screen.getByRole('group', { name: 'Delete 绿?' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Cancel' })).toHaveFocus();
    await user.click(second);
    expect(screen.queryByRole('group', { name: 'Delete 绿?' })).not.toBeInTheDocument();
    expect(screen.getByRole('group', { name: 'Delete 学习?' })).toBeVisible();
    await user.keyboard('{Escape}');
    expect(second).toHaveFocus();
    expect(screen.queryByRole('group', { name: /^Delete / })).not.toBeInTheDocument();
    await user.click(first);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(first).toHaveFocus();
    expect(deleteFlashcard).not.toHaveBeenCalled();
  });

  it('waits for confirmation from the API, prevents duplicate writes, and restores the last-card empty state', async () => {
    let complete!: () => void;
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [study], total: 1 }).mockResolvedValueOnce(empty);
    vi.mocked(deleteFlashcard).mockReturnValue(new Promise((resolve) => { complete = resolve; }));
    const user = show('/flashcards');
    await user.click(await screen.findByRole('button', { name: 'Delete 学习' }));
    await user.click(screen.getByRole('button', { name: 'Delete flashcard' }));
    const deleting = screen.getByRole('button', { name: 'Deleting…' });
    expect(deleting).toHaveAttribute('aria-disabled', 'true');
    await user.click(deleting);
    await user.keyboard('{Escape}');
    expect(deleteFlashcard).toHaveBeenCalledExactlyOnceWith(1);
    expect(screen.queryByText('Flashcard deleted.')).not.toBeInTheDocument();
    complete();
    expect(await screen.findByText('Flashcard deleted.')).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'No flashcards yet' })).toBeVisible();
    expect(screen.queryByRole('link', { name: /Study/ })).not.toBeInTheDocument();
  });

  it('leaves the card visible after a rejection and only retries on explicit confirmation', async () => {
    vi.mocked(deleteFlashcard).mockRejectedValueOnce(new ApiError(403, 'CSRF_INVALID', 'Try again'));
    const user = show('/flashcards');
    await user.click(await screen.findByRole('button', { name: 'Delete 学习' }));
    await user.click(screen.getByRole('button', { name: 'Delete flashcard' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't delete this card. Try again.");
    expect(screen.getByRole('heading', { name: '学习' })).toBeVisible();
    expect(deleteFlashcard).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(1);
    vi.mocked(deleteFlashcard).mockResolvedValueOnce(undefined);
    await user.click(screen.getByRole('button', { name: 'Delete flashcard' }));
    expect(await screen.findByText('Flashcard deleted.')).toBeInTheDocument();
    expect(deleteFlashcard).toHaveBeenCalledTimes(2);
  });

  it.each([
    [new UnconfirmedWriteError(), "We couldn't confirm the deletion."],
    [new ApiError(404, 'NOT_FOUND', 'Not found'), 'This card is no longer in your collection.'],
  ])('requires a fresh read when a deletion cannot be verified', async (error, message) => {
    vi.mocked(deleteFlashcard).mockRejectedValueOnce(error);
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [study], total: 1 }).mockResolvedValueOnce(empty);
    const user = show('/flashcards');
    const remove = await screen.findByRole('button', { name: 'Delete 学习' });
    await user.click(remove);
    await user.click(screen.getByRole('button', { name: 'Delete flashcard' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.getByRole('button', { name: 'Reload collection' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await user.click(remove);
    expect(screen.queryByRole('button', { name: 'Delete flashcard' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Reload collection' }));
    expect(await screen.findByRole('heading', { name: 'No flashcards yet' })).toBeVisible();
    expect(screen.queryByText('Flashcard deleted.')).not.toBeInTheDocument();
    expect(deleteFlashcard).toHaveBeenCalledTimes(1);
  });
});

describe('study', () => {
  it('distinguishes loading, error, and no cards, and only shows creation when it is empty', async () => {
    vi.mocked(listFlashcards).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(empty);
    const user = show('/study');
    expect(screen.getByText('Loading flashcards…')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your flashcards.");
    expect(screen.queryByRole('link', { name: 'New flashcard' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Add a flashcard to start studying' })).toBeVisible();
    expect(screen.getByRole('link', { name: 'New flashcard' })).toHaveAttribute('href', '/flashcards/new');
    expect(screen.queryByRole('button', { name: 'Show answer' })).not.toBeInTheDocument();
  });

  it('keeps the answer out of the DOM until reveal and supports one-card keyboard study', async () => {
    vi.mocked(listFlashcards).mockResolvedValue({ items: [study], total: 1 });
    const user = show('/study');
    const toggle = await screen.findByRole('button', { name: 'Show answer' });
    expect(screen.getByRole('status')).toHaveTextContent('1 of 1: 学习');
    expect(screen.queryByRole('button', { name: 'Shuffle' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '学习' })).toHaveAttribute('lang', 'zh-Hans');
    expect(screen.queryByText('xuéxí')).not.toBeInTheDocument();
    expect(screen.queryByText(sentencePinyin)).not.toBeInTheDocument();
    await user.tab();
    expect(toggle).toHaveFocus();
    await user.keyboard(' ');
    expect(toggle).toHaveFocus();
    expect(toggle).toHaveAccessibleName('Hide answer');
    expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const answer = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(answer).toBeVisible();
    expect(within(answer).getByText(sentencePinyin)).toHaveAttribute('lang', 'zh-Latn-pinyin');
    expect(within(answer).getByText('xuéxí')).toHaveAttribute('lang', 'zh-Latn-pinyin');
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('button', { name: 'Previous' })).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('button', { name: 'Next' })).toHaveAttribute('aria-disabled', 'true');
    expect(answer).toBeVisible();
    await user.click(toggle);
    expect(answer).not.toBeVisible();
    expect(screen.queryByText(sentencePinyin)).not.toBeInTheDocument();
  });

  it('shuffles a copy, keeps focus, resets the answer, and visits each card once', async () => {
    const inputOrder = [green, water, study];
    vi.mocked(listFlashcards).mockResolvedValue({ items: inputOrder, total: 3 });
    const user = show('/study');
    await user.click(await screen.findByRole('button', { name: 'Show answer' }));
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await user.click(screen.getByRole('button', { name: 'Show answer' }));
    const shuffle = screen.getByRole('button', { name: 'Shuffle' });
    const random = vi.spyOn(Math, 'random').mockReturnValue(0);
    try {
      await user.click(shuffle);
      expect(shuffle).toHaveFocus();
      expect(screen.getByRole('status')).toHaveTextContent('1 of 3: 水. Shuffled.');
      expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
      const prompt = () => within(screen.getByRole('article')).getByRole('heading').textContent;
      const visited = [prompt()];
      await user.click(screen.getByRole('button', { name: 'Next' }));
      visited.push(prompt());
      await user.click(screen.getByRole('button', { name: 'Next' }));
      visited.push(prompt());
      expect(visited).toEqual(['水', '学习', '绿']);
      expect(inputOrder.map(({ id }) => id)).toEqual([3, 2, 1]);
      expect(listFlashcards).toHaveBeenCalledTimes(1);
      await user.click(screen.getByRole('link', { name: 'Back to my flashcards' }));
      await user.click(await screen.findByRole('link', { name: 'Study all 3' }));
      expect(await screen.findByRole('status')).toHaveTextContent('1 of 3: 绿');
    } finally {
      random.mockRestore();
    }
  });

  it('guards Study shortcuts against focus, modifiers, composition, repeat and preventDefault', async () => {
    const user = show('/study');
    const toggle = await screen.findByRole('button', { name: 'Show answer' });
    const heading = screen.getByRole('heading', { name: 'Study' });
    heading.focus();
    await user.keyboard(' {ArrowRight}');
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3: 水');
    expect(toggle).toHaveAccessibleName('Show answer');
    await user.keyboard('{ArrowLeft}{ArrowLeft}');
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3: 绿');
    for (const options of [{ isComposing: true }, { keyCode: 229 }, { repeat: true }, { shiftKey: true }, { ctrlKey: true }]) {
      fireEvent.keyDown(heading, { key: 'ArrowRight', ...options });
    }
    const cancelled = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, key: 'ArrowRight' });
    cancelled.preventDefault();
    fireEvent(heading, cancelled);
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3: 绿');
    toggle.focus();
    await user.keyboard('{ArrowRight} ');
    expect(screen.getByRole('status')).toHaveTextContent('1 of 3: 绿');
    expect(toggle).toHaveAccessibleName('Hide answer');
    screen.getByRole('button', { name: 'Next' }).focus();
    await user.keyboard(' ');
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3: 水');
    expect(toggle).toHaveAccessibleName('Show answer');
    await user.click(screen.getByRole('link', { name: 'Back to my flashcards' }));
    await user.click(await screen.findByRole('link', { name: 'New flashcard' }));
    const term = screen.getByRole('textbox', { name: 'Hanzi' });
    fireEvent.compositionStart(term);
    fireEvent.keyDown(term, { key: ' ', isComposing: true });
    fireEvent.keyDown(term, { key: 'Enter', isComposing: true });
    fireEvent.change(term, { target: { value: '学习' } });
    fireEvent.compositionEnd(term, { data: '学习' });
    expect(term).toHaveValue('学习');
    expect(createFlashcard).not.toHaveBeenCalled();
  });

  it('does not flip while text is selected, resets on moves and reentry, and never writes', async () => {
    const user = show('/flashcards?q=ignored');
    await user.click(await screen.findByRole('link', { name: 'Study all 3' }));
    const surface = await screen.findByRole('article');
    const active = within(surface).getByRole('heading');
    const selection = window.getSelection()!;
    selection.setBaseAndExtent(active.firstChild!, 0, active.firstChild!, 1);
    expect(selection.isCollapsed).toBe(false);
    fireEvent.click(surface, { detail: 1 });
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
    selection.removeAllRanges();
    fireEvent.click(surface, { detail: 1 });
    expect(screen.getByRole('button', { name: 'Hide answer' })).toBeVisible();
    const next = screen.getByRole('button', { name: 'Next' });
    await user.click(next);
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3: 水');
    expect(screen.queryByText('green')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show answer' }));
    expect(screen.getByText('water')).toBeVisible();
    expect(within(surface).queryByText('Example sentence')).not.toBeInTheDocument();
    await user.click(next);
    await user.click(next);
    expect(next).toHaveFocus();
    expect(next).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByRole('status')).toHaveTextContent('3 of 3: 学习');
    expect(screen.queryByText(sentencePinyin)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Show answer' }));
    await user.click(screen.getByRole('button', { name: 'Previous' }));
    expect(screen.getByRole('status')).toHaveTextContent('2 of 3: 水');
    expect(screen.queryByText('water')).not.toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal));
    await user.click(screen.getByRole('link', { name: 'Back to my flashcards' }));
    await user.click(await screen.findByRole('link', { name: 'Study all 3' }));
    expect(await screen.findByRole('status')).toHaveTextContent('1 of 3: 绿');
    expect(screen.getByRole('button', { name: 'Show answer' })).toBeVisible();
    expect(listFlashcards).toHaveBeenCalledTimes(4);
    expect(createFlashcard).not.toHaveBeenCalled();
    expect(updateFlashcard).not.toHaveBeenCalled();
    expect(deleteFlashcard).not.toHaveBeenCalled();
  });
});
