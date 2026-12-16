import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import { ApiError, UnconfirmedWriteError, createFlashcard, getAiStatus, getOrganization, listFlashcards } from './services/api';
import type { Flashcard } from './types/flashcard';

vi.mock('./services/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/api')>(),
  createFlashcard: vi.fn(),
  getAiStatus: vi.fn(),
  getOrganization: vi.fn(),
  listFlashcards: vi.fn(),
}));

const sentencePinyin = 'Wǒ měitiān xuéxí Zhōngwén.';
const study: Flashcard = {
  id: 1, term: '学习', pronunciation: 'xuéxí', meaning: 'to study',
  exampleSentence: '我每天学习中文。', exampleSentencePinyin: sentencePinyin,
  sentenceTranslation: 'I study Chinese every day.',
  notes: null, languageCode: 'zh-Hans', createdAt: '2026-12-15T00:00:00Z', updatedAt: '2026-12-15T00:00:00Z',
};
const green: Flashcard = {
  ...study, id: 2, term: '绿', pronunciation: 'lǜ', meaning: 'green',
  exampleSentence: null, exampleSentencePinyin: null, sentenceTranslation: null,
};
const empty = { items: [], total: 0 };

function show(path = '/') {
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getAiStatus).mockResolvedValue({ enabled: false });
  vi.mocked(getOrganization).mockResolvedValue({ folders: [], decks: [], categories: [], assignments: [] });
  vi.mocked(listFlashcards).mockResolvedValue(empty);
});

describe('collection', () => {
  it('distinguishes a pending fetch from an empty collection', async () => {
    show();
    expect(screen.getByText('Loading flashcards…')).toBeInTheDocument();
    expect(screen.queryByText('No flashcards yet')).not.toBeInTheDocument();
    expect(await screen.findByText('No flashcards yet')).toBeInTheDocument();
    expect(screen.getByText('0 cards')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New flashcard' })).toBeInTheDocument();
  });

  it('shows failure rather than empty, and retries just the read', async () => {
    vi.mocked(listFlashcards).mockRejectedValueOnce(new Error('offline'));
    const user = show('/flashcards');
    expect(await screen.findByText("We couldn't load your flashcards.")).toBeInTheDocument();
    expect(screen.queryByText('No flashcards yet')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('No flashcards yet')).toBeInTheDocument();
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(createFlashcard).not.toHaveBeenCalled();
  });

  it('preserves response order and exposes only populated details', async () => {
    vi.mocked(listFlashcards).mockResolvedValue({ items: [green, study], total: 2 });
    const user = show('/flashcards');
    expect(await screen.findByText('2 cards')).toBeInTheDocument();
    const [first, second] = screen.getAllByRole('listitem');
    expect(within(first!).getByRole('heading', { name: '绿' })).toHaveAttribute('lang', 'zh-Hans');
    expect(within(first!).getByText('lǜ')).toHaveAttribute('lang', 'zh-Latn-pinyin');
    expect(within(first!).queryByText('Details')).not.toBeInTheDocument();
    const summary = within(second!).getByText('Details');
    await user.click(summary);
    expect(summary.closest('details')).toHaveAttribute('open');
    expect(within(second!).getByText('我每天学习中文。')).toHaveAttribute('lang', 'zh-Hans');
    expect(within(second!).getByText(sentencePinyin)).toHaveAttribute('lang', 'zh-Latn-pinyin');
    expect([...second!.querySelectorAll('dd')].map((entry) => entry.textContent)).toEqual([
      study.exampleSentence, sentencePinyin, study.sentenceTranslation,
    ]);
    expect(within(second!).queryByText('Notes')).not.toBeInTheDocument();
  });

  it('offers Details when example Pinyin is the only optional value', async () => {
    vi.mocked(listFlashcards).mockResolvedValue({ items: [{ ...green, exampleSentencePinyin: sentencePinyin }], total: 1 });
    const user = show('/flashcards');
    const summary = await screen.findByText('Details');
    await user.click(summary);
    expect(summary.closest('details')).toHaveAttribute('open');
    expect(screen.getByText(sentencePinyin)).toBeVisible();
    expect(screen.queryByText('Example sentence', { exact: true })).not.toBeInTheDocument();
    expect(screen.queryByText('Sentence translation')).not.toBeInTheDocument();
  });

  it('distinguishes a filtered no-match response from zero saved cards', async () => {
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [], total: 2 });
    show('/flashcards?q=train');
    expect(await screen.findByText('No matches for “train”.')).toBeInTheDocument();
    expect(screen.getByText('0 of 2 cards')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clear search' })).toHaveAttribute('href', '/flashcards');
    expect(screen.queryByText('No flashcards yet')).not.toBeInTheDocument();
  });
});

describe('create a flashcard', () => {
  it('preserves the full draft and focuses the first invalid field after server validation', async () => {
    vi.mocked(createFlashcard).mockRejectedValue(new ApiError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', {
      term: 'Enter the Hanzi for this word.', meaning: 'Use 255 characters or fewer.',
    }));
    const user = show('/flashcards/new');
    const term = screen.getByRole('textbox', { name: 'Hanzi' });
    const meaning = screen.getByRole('textbox', { name: 'English meaning' });
    const save = screen.getByRole('button', { name: 'Save flashcard' });
    expect(save.closest('form')).toHaveAttribute('novalidate');
    expect(meaning).not.toHaveAttribute('maxlength');
    fireEvent.change(term, { target: { value: '   ' } });
    fireEvent.change(meaning, { target: { value: 'a'.repeat(256) } });
    await user.type(screen.getByRole('textbox', { name: 'Pinyin' }), 'xuéxí');
    await user.click(save);
    expect(await screen.findByText('Enter the Hanzi for this word.')).toBeInTheDocument();
    expect(term).toHaveFocus();
    expect(term).toHaveAttribute('aria-invalid', 'true');
    expect(term).toHaveAccessibleDescription('Enter the Hanzi for this word.');
    expect(meaning).toHaveValue('a'.repeat(256));
    expect(screen.getByRole('textbox', { name: 'Pinyin' })).toHaveValue('xuéxí');
    expect(screen.queryByText('Flashcard added.')).not.toBeInTheDocument();
  });

  it('preserves example Pinyin and focuses its field when the server rejects it', async () => {
    const message = 'Use at most 2000 characters for the example sentence Pinyin.';
    vi.mocked(createFlashcard).mockRejectedValue(new ApiError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', {
      exampleSentencePinyin: message,
    }));
    const user = show('/flashcards/new');
    const field = screen.getByRole('textbox', { name: 'Example sentence Pinyin' });
    const pasted = sentencePinyin.repeat(100);
    expect(field).toHaveAttribute('lang', 'zh-Latn-pinyin');
    expect(field).not.toHaveAttribute('maxlength');
    expect(field).not.toBeRequired();
    fireEvent.change(field, { target: { value: pasted } });
    await user.click(screen.getByRole('button', { name: 'Save flashcard' }));
    expect(createFlashcard).toHaveBeenCalledWith(expect.objectContaining({ exampleSentencePinyin: pasted }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(message);
    expect(field).toHaveValue(pasted);
  });

  it('prevents duplicate in-flight submissions and keeps success separate from the next read', async () => {
    let confirm!: (card: Flashcard) => void;
    vi.mocked(createFlashcard).mockReturnValue(new Promise((resolve) => { confirm = resolve; }));
    vi.mocked(listFlashcards).mockRejectedValue(new Error('offline'));
    show('/flashcards/new');
    const save = screen.getByRole('button', { name: 'Save flashcard' });
    const form = save.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(createFlashcard).toHaveBeenCalledTimes(1);
    expect(save).toBeDisabled();
    confirm(study);
    expect(await screen.findByText('Flashcard added.')).toBeInTheDocument();
    expect(await screen.findByText("We couldn't load your flashcards.")).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Save flashcard' })).not.toBeInTheDocument();
  });

  it.each([
    [new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable'), "We couldn't save this card. Try again."],
    [new UnconfirmedWriteError(), "We couldn't confirm the save. Check your collection before trying again."],
  ])('preserves the draft and does not auto-replay a failed write', async (failure, message) => {
    vi.mocked(createFlashcard).mockRejectedValue(failure);
    const user = show('/flashcards/new');
    const term = screen.getByRole('textbox', { name: 'Hanzi' });
    await user.type(term, '学习');
    await user.click(screen.getByRole('button', { name: 'Save flashcard' }));
    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(message));
    expect(term).toHaveValue('学习');
    expect(createFlashcard).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Flashcard added.')).not.toBeInTheDocument();
  });
});
