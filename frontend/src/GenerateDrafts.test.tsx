import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
import {
  ApiError,
  UnconfirmedWriteError,
  createFlashcard,
  createFlashcardsBatch,
  deleteFlashcard,
  generateFlashcardDrafts,
  getAiStatus,
  getFlashcard,
  getOrganization,
  listFlashcards,
  updateFlashcard,
} from './services/api';
import type {
  AiStatus,
  BatchCreateFlashcardsResponse,
  Flashcard,
  FlashcardDraft,
  GenerateDraftsResponse,
  GeneratedDraftResponse,
} from './types/flashcard';

vi.mock('./services/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/api')>(),
  createFlashcard: vi.fn(),
  createFlashcardsBatch: vi.fn(),
  deleteFlashcard: vi.fn(),
  generateFlashcardDrafts: vi.fn(),
  getAiStatus: vi.fn(),
  getFlashcard: vi.fn(),
  getOrganization: vi.fn(),
  listFlashcards: vi.fn(),
  updateFlashcard: vi.fn(),
}));

const approvedNotice =
  "Your prompt and FlingoCard's generation instructions are sent to DeepSeek (api.deepseek.com, servers in China). "
  + 'Your saved flashcards and search history are never sent. DeepSeek may retain or use API inputs under its Open '
  + 'Platform terms, and each request uses your configured prepaid API balance. Avoid entering personal or sensitive '
  + 'information.';

const enabledStatus: AiStatus = {
  enabled: true,
  provider: 'DeepSeek',
  notice: approvedNotice,
  maxPromptLength: 500,
};

const water: Flashcard = {
  id: 1,
  term: '水',
  pronunciation: 'shuǐ',
  meaning: 'water',
  exampleSentence: null,
  exampleSentencePinyin: null,
  sentenceTranslation: null,
  notes: null,
  languageCode: 'zh-Hans',
  createdAt: '2026-12-15T00:00:00Z',
  updatedAt: '2026-12-15T00:00:00Z',
};

const sampleDrafts: GeneratedDraftResponse[] = [
  {
    term: '菜单',
    pronunciation: 'càidān',
    meaning: 'menu',
    exampleSentence: '请给我看菜单。',
    exampleSentencePinyin: 'Qǐng gěi wǒ kàn càidān.',
    sentenceTranslation: 'Please let me see the menu.',
    notes: 'Useful at restaurants.',
  },
  {
    term: '茶',
    pronunciation: 'chá',
    meaning: 'tea',
    exampleSentence: null,
    exampleSentencePinyin: '   ',
    sentenceTranslation: null,
    notes: null,
  },
  {
    term: '米饭',
    pronunciation: 'mǐfàn',
    meaning: 'cooked rice',
    exampleSentence: '我要一碗米饭。',
    exampleSentencePinyin: 'Wǒ yào yī wǎn mǐfàn.',
    sentenceTranslation: 'I want a bowl of rice.',
    notes: null,
  },
];

function show(path = '/flashcards/generate') {
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>);
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  vi.mocked(getAiStatus).mockResolvedValue(enabledStatus);
  vi.mocked(getOrganization).mockResolvedValue({ folders: [], decks: [], categories: [], assignments: [] });
  vi.mocked(listFlashcards).mockResolvedValue({ items: [], total: 0 });
});

describe('optional AI availability and entry points (A12)', () => {
  it('shows Generate drafts beside New flashcard on an empty collection when enabled', async () => {
    show('/flashcards');
    const emptyPanel = (await screen.findByRole('heading', { name: 'No flashcards yet' })).closest('.quiet-panel')!;
    expect(within(emptyPanel as HTMLElement).getByRole('link', { name: 'Generate drafts' })).toHaveAttribute(
      'href',
      '/flashcards/generate',
    );
    expect(within(emptyPanel as HTMLElement).getByRole('link', { name: 'New flashcard' })).toHaveAttribute(
      'href',
      '/flashcards/new',
    );
  });

  it('shows Generate drafts in header actions on a populated collection when enabled', async () => {
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [water], total: 1 });
    show('/flashcards');
    expect(await screen.findByText('1 card')).toBeInTheDocument();
    const headerActions = screen.getByRole('link', { name: 'Study 1 card' }).closest('.collection-actions')!;
    expect(within(headerActions as HTMLElement).getByRole('link', { name: 'Generate drafts' })).toHaveAttribute(
      'href',
      '/flashcards/generate',
    );
    expect(within(headerActions as HTMLElement).getByRole('link', { name: 'New flashcard' })).toHaveAttribute(
      'href',
      '/flashcards/new',
    );
  });

  it('does not block or break a populated collection when AI status fails', async () => {
    vi.mocked(getAiStatus).mockRejectedValueOnce(new Error('offline'));
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [water], total: 1 });
    show('/flashcards');
    expect(await screen.findByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Generate drafts' })).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not delay collection loading while AI status stays pending', async () => {
    vi.mocked(getAiStatus).mockReturnValueOnce(new Promise(() => {}));
    show('/flashcards');
    expect(await screen.findByRole('heading', { name: 'No flashcards yet' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Generate drafts' })).not.toBeInTheDocument();
  });

  it.each([
    ['disabled', () => vi.mocked(getAiStatus).mockResolvedValueOnce({ enabled: false })],
    ['failed', () => vi.mocked(getAiStatus).mockRejectedValueOnce(new Error('offline'))],
  ])('shows manual fallback on direct visit when AI status is %s', async (_label, setupStatus) => {
    setupStatus();
    show('/flashcards/generate');
    expect(screen.getByText('Checking draft generation…')).toBeInTheDocument();
    expect(await screen.findByText(/Draft generation is unavailable right now\./)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New flashcard' })).toHaveAttribute('href', '/flashcards/new');
    expect(screen.getAllByRole('link', { name: 'Back to my flashcards' })[0]).toHaveAttribute('href', '/flashcards');
    expect(generateFlashcardDrafts).not.toHaveBeenCalled();
  });
});

describe('asking for vocabulary (A13, A14, A15, A21)', () => {
  it('shows the inline disclosure without a consent checkbox and stays IME-safe and unpersisted', async () => {
    const user = show('/flashcards/generate');
    const promptBox = await screen.findByRole('textbox', { name: 'What would you like to learn?' });
    const form = promptBox.closest('form')!;
    expect(form).toHaveAttribute('novalidate');
    expect(promptBox).not.toHaveAttribute('maxlength');
    expect(promptBox).not.toHaveAttribute('required');
    expect(promptBox).toHaveAttribute('aria-required', 'true');
    expect(promptBox).not.toHaveAttribute('aria-invalid');
    expect(promptBox).toHaveAccessibleDescription(
      'Example: “Give me five beginner words for ordering lunch.” Up to 500 characters; up to five drafts can be returned.',
    );
    expect(screen.getByText(approvedNotice)).toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'New flashcard' })).toHaveAttribute('href', '/flashcards/new');
    expect(generateFlashcardDrafts).not.toHaveBeenCalled();

    await user.type(promptBox, 'ordering{Enter}lunch');
    expect(promptBox).toHaveValue('ordering\nlunch');
    fireEvent.compositionStart(promptBox);
    fireEvent.keyDown(promptBox, { key: 'Enter', isComposing: true });
    fireEvent.compositionEnd(promptBox, { data: '午饭' });
    expect(generateFlashcardDrafts).not.toHaveBeenCalled();
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
    expect(window.location.search).toBe('');
  });

  it('does not truncate 501 characters and focuses the prompt when validation fails', async () => {
    const message = 'Use at most 500 characters for your request.';
    vi.mocked(generateFlashcardDrafts).mockRejectedValueOnce(
      new ApiError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', { prompt: message }),
    );
    const user = show('/flashcards/generate');
    const promptBox = await screen.findByRole('textbox', { name: 'What would you like to learn?' });
    const longPrompt = 'a'.repeat(501);
    fireEvent.change(promptBox, { target: { value: longPrompt } });
    expect(promptBox).toHaveValue(longPrompt);

    await user.click(screen.getByRole('button', { name: 'Generate drafts' }));
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(promptBox).toHaveFocus();
    expect(promptBox).toHaveAttribute('aria-invalid', 'true');
    expect(promptBox).toHaveAccessibleDescription(expect.stringContaining(message));
    expect(promptBox).toHaveValue(longPrompt);

    await user.type(promptBox, '!');
    expect(screen.queryByText(message)).not.toBeInTheDocument();
    expect(promptBox).not.toHaveAttribute('aria-invalid');
  });

  it('prevents duplicate submissions and aborts and ignores late replies when leaving', async () => {
    let resolveLate!: (value: GenerateDraftsResponse) => void;
    vi.mocked(generateFlashcardDrafts).mockReturnValueOnce(new Promise((resolve) => { resolveLate = resolve; }));
    const user = show('/flashcards/generate');
    const promptBox = await screen.findByRole('textbox', { name: 'What would you like to learn?' });
    await user.type(promptBox, 'ordering lunch');
    const submitButton = screen.getByRole('button', { name: 'Generate drafts' });
    const form = submitButton.closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);

    expect(generateFlashcardDrafts).toHaveBeenCalledTimes(1);
    const [, passedSignal] = vi.mocked(generateFlashcardDrafts).mock.calls[0]!;
    expect(passedSignal).toBeInstanceOf(AbortSignal);
    expect(passedSignal?.aborted).toBe(false);
    expect(screen.getByRole('button', { name: 'Generating…' })).toBeDisabled();
    expect(promptBox).toHaveAttribute('readonly');

    await user.click(screen.getByRole('link', { name: 'Back to my flashcards' }));
    expect(await screen.findByRole('heading', { name: 'My flashcards' })).toBeInTheDocument();
    expect(passedSignal?.aborted).toBe(true);

    await act(async () => {
      resolveLate({ drafts: sampleDrafts });
    });
    expect(screen.queryByRole('heading', { name: 'Review drafts' })).not.toBeInTheDocument();
    expect(createFlashcard).not.toHaveBeenCalled();
  });

  it.each([
    [
      new ApiError(429, 'AI_RATE_LIMITED', 'Rate limited'),
      'Draft generation is busy or temporarily limited. Wait a moment before trying again, or add a flashcard manually.',
    ],
    [
      new ApiError(502, 'AI_INVALID_RESPONSE', 'Bad reply'),
      'Draft generation returned an unusable response. Revise your request and try again, or add a flashcard manually.',
    ],
    [
      new ApiError(503, 'AI_UNAVAILABLE', 'Unavailable'),
      'Draft generation is unavailable right now. Use New flashcard to add a card manually.',
    ],
    [
      new ApiError(504, 'AI_TIMEOUT', 'Timed out'),
      'Draft generation timed out before completing. Try again, revise your request, or add a flashcard manually.',
    ],
    [
      new ApiError(403, 'CSRF_INVALID', 'Invalid CSRF'),
      'The security token expired. Try generating drafts again.',
    ],
    [
      new TypeError('offline'),
      "We couldn't reach draft generation. Check your request and try again, or add a flashcard manually.",
    ],
  ])('keeps prompt editable on failure without auto-retrying or mentioning collection check: %s', async (failure, expected) => {
    vi.mocked(generateFlashcardDrafts).mockRejectedValueOnce(failure);
    const user = show('/flashcards/generate');
    const promptBox = await screen.findByRole('textbox', { name: 'What would you like to learn?' });
    await user.type(promptBox, 'ordering lunch');
    await user.click(screen.getByRole('button', { name: 'Generate drafts' }));

    await waitFor(() => expect(screen.getByRole('alert')).toHaveTextContent(expected));
    expect(expected).not.toMatch(/check your collection/i);
    expect(promptBox).toHaveValue('ordering lunch');
    expect(promptBox).not.toHaveAttribute('readonly');
    expect(generateFlashcardDrafts).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('heading', { name: 'Review drafts' })).not.toBeInTheDocument();
  });
});

describe('reviewing, editing, selecting, and discarding drafts (A16, A21)', () => {
  it('replaces Step 1 with Step 2, renders safe plain text and optional details, and handles shorter batches', async () => {
    vi.mocked(generateFlashcardDrafts).mockResolvedValueOnce({
      drafts: [
        sampleDrafts[0]!,
        {
          term: '<script>alert(1)</script>',
          pronunciation: 'cèshì',
          meaning: '<b>bold</b>',
          exampleSentence: null,
          exampleSentencePinyin: '   ',
          sentenceTranslation: '',
          notes: 'Safe text',
        },
      ],
    });

    const user = show('/flashcards/generate');
    await user.type(await screen.findByRole('textbox', { name: 'What would you like to learn?' }), 'lunch');
    await user.click(screen.getByRole('button', { name: 'Generate drafts' }));

    const reviewHeading = await screen.findByRole('heading', { name: 'Review drafts' });
    expect(reviewHeading).toHaveAttribute('tabindex', '-1');
    expect(reviewHeading).toHaveFocus();
    expect(document.title).toBe('Review drafts | FlingoCard');
    expect(screen.queryByRole('textbox', { name: 'What would you like to learn?' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /generate|regenerate/i })).not.toBeInTheDocument();

    expect(screen.getByText('AI can make mistakes. Check the words, tones, and meanings.')).toBeInTheDocument();
    expect(screen.getByText('Leaving or refreshing clears unsaved drafts.')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 of 2 selected · Nothing saved yet');
    expect(screen.getByRole('button', { name: 'Save 2 cards' })).toBeEnabled();

    expect(screen.getByText('<script>alert(1)</script>')).toBeInTheDocument();
    expect(screen.getByText('<b>bold</b>')).toBeInTheDocument();
    expect(document.querySelector('script')).not.toBeInTheDocument();

    const groups = screen.getAllByRole('group');
    expect(groups.map((group) => group.querySelector('legend')?.textContent)).toEqual(['Draft 1', 'Draft 2']);
    expect([...groups[0]!.querySelectorAll('dd')].map((dd) => dd.textContent)).toEqual([
      '请给我看菜单。',
      'Qǐng gěi wǒ kàn càidān.',
      'Please let me see the menu.',
      'Useful at restaurants.',
    ]);
    expect(within(groups[0]!).getByText('请给我看菜单。')).toHaveAttribute('lang', 'zh-Hans');
    expect(within(groups[0]!).getByText('Qǐng gěi wǒ kàn càidān.')).toHaveAttribute('lang', 'zh-Latn-pinyin');
    expect([...groups[1]!.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual(['Notes']);
  });

  it('keeps 7-field edits across collapse/reopen and deselect/reselect, ensures unique IDs and valid markup, and discards immediately', async () => {
    vi.mocked(generateFlashcardDrafts).mockResolvedValueOnce({ drafts: sampleDrafts });
    const confirmSpy = vi.spyOn(window, 'confirm');

    try {
      const user = show('/flashcards/generate');
      await user.type(await screen.findByRole('textbox', { name: 'What would you like to learn?' }), 'lunch');
      await user.click(screen.getByRole('button', { name: 'Generate drafts' }));
      await screen.findByRole('heading', { name: 'Review drafts' });

      expect(document.querySelectorAll('form')).toHaveLength(1);
      const checkboxes = screen.getAllByRole('checkbox');
      expect(checkboxes).toHaveLength(3);
      for (const checkbox of checkboxes) {
        expect(checkbox.closest('ul, ol')).toBeNull();
        expect(checkbox.nextElementSibling?.tagName).toBe('LABEL');
        expect(checkbox.nextElementSibling).toHaveAttribute('for', checkbox.id);
      }

      const edit1 = screen.getByRole('button', { name: 'Edit draft 1' });
      const edit2 = screen.getByRole('button', { name: 'Edit draft 2' });
      expect(edit2).toHaveAttribute('aria-expanded', 'false');
      await user.click(edit1);
      await user.click(edit2);
      expect(edit1).toHaveAttribute('aria-expanded', 'true');
      expect(edit2).toHaveAttribute('aria-expanded', 'true');

      const allFields = screen.getAllByRole('textbox');
      const ids = allFields.map((field) => field.id);
      const names = allFields.map((field) => field.getAttribute('name'));
      expect(new Set(ids).size).toBe(14);
      expect(new Set(names).size).toBe(14);

      const draft2Group = screen.getByRole('group', { name: 'Draft 2' });
      const draft2Fields = [
        ['Hanzi', '绿茶'],
        ['Pinyin', 'lǜchá'],
        ['English meaning', 'green tea'],
        ['Example sentence', '我喜欢喝绿茶。'],
        ['Example sentence Pinyin', 'Wǒ xǐhuan hē lǜchá.'],
        ['Sentence translation', 'I like to drink green tea.'],
        ['Notes', '   '],
      ] as const;

      for (const [label, value] of draft2Fields) {
        const input = within(draft2Group).getByRole('textbox', { name: label });
        await user.clear(input);
        fireEvent.change(input, { target: { value } });
      }
      expect([...draft2Group.querySelectorAll('dt')].map((dt) => dt.textContent)).toEqual([
        'Example sentence',
        'Example sentence Pinyin',
        'Sentence translation',
      ]);

      await user.click(edit2);
      expect(edit2).toHaveAttribute('aria-expanded', 'false');
      expect(within(draft2Group).queryByRole('textbox')).not.toBeInTheDocument();
      expect(within(draft2Group).queryByText('Notes')).not.toBeInTheDocument();

      const include1 = screen.getByRole('checkbox', { name: 'Include draft 1' });
      const include2 = screen.getByRole('checkbox', { name: 'Include draft 2' });
      const include3 = screen.getByRole('checkbox', { name: 'Include draft 3' });

      await user.click(include2);
      expect(screen.getByRole('status')).toHaveTextContent('2 of 3 selected · Nothing saved yet');
      expect(screen.getByRole('button', { name: 'Save 2 cards' })).toBeEnabled();

      await user.click(include1);
      expect(screen.getByRole('status')).toHaveTextContent('1 of 3 selected · Nothing saved yet');
      expect(screen.getByRole('button', { name: 'Save 1 card' })).toBeEnabled();

      await user.click(include3);
      expect(screen.getByRole('status')).toHaveTextContent('0 of 3 selected · Nothing saved yet');
      expect(screen.getByText('Select at least one draft to save.')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Save cards' })).toBeDisabled();

      await user.click(include2);
      await user.click(edit2);
      for (const [label, value] of draft2Fields) {
        expect(within(draft2Group).getByRole('textbox', { name: label })).toHaveValue(value);
      }

      await user.click(screen.getByRole('button', { name: 'Discard drafts' }));
      expect(confirmSpy).not.toHaveBeenCalled();
      const generateHeading = await screen.findByRole('heading', { name: 'Generate drafts' });
      expect(generateHeading).toHaveFocus();
      expect(screen.getByRole('textbox', { name: 'What would you like to learn?' })).toHaveValue('');
      expect(createFlashcard).not.toHaveBeenCalled();
      expect(createFlashcardsBatch).not.toHaveBeenCalled();
      expect(updateFlashcard).not.toHaveBeenCalled();
      expect(deleteFlashcard).not.toHaveBeenCalled();
      expect(getFlashcard).not.toHaveBeenCalled();
    } finally {
      confirmSpy.mockRestore();
    }
  });

  it('preserves draft numbers when two drafts share identical Hanzi', async () => {
    vi.mocked(generateFlashcardDrafts).mockResolvedValueOnce({
      drafts: [
        { term: '菜单', pronunciation: 'càidān', meaning: 'menu' },
        { term: '菜单', pronunciation: 'càidān', meaning: 'list of dishes' },
      ],
    });
    const user = show('/flashcards/generate');
    await user.type(await screen.findByRole('textbox', { name: 'What would you like to learn?' }), 'menu');
    await user.click(screen.getByRole('button', { name: 'Generate drafts' }));

    await screen.findByRole('heading', { name: 'Review drafts' });
    const draft1 = screen.getByRole('group', { name: 'Draft 1' });
    const draft2 = screen.getByRole('group', { name: 'Draft 2' });
    expect(within(draft1).getByRole('checkbox', { name: 'Include draft 1' })).toBeChecked();
    expect(within(draft2).getByRole('checkbox', { name: 'Include draft 2' })).toBeChecked();
    expect(within(draft1).getByRole('button', { name: 'Edit draft 1' })).toBeInTheDocument();
    expect(within(draft2).getByRole('button', { name: 'Edit draft 2' })).toBeInTheDocument();

    await user.click(within(draft1).getByRole('checkbox', { name: 'Include draft 1' }));
    expect(within(draft1).getByRole('checkbox', { name: 'Include draft 1' })).not.toBeChecked();
    expect(within(draft2).getByRole('checkbox', { name: 'Include draft 2' })).toBeChecked();
    expect(within(draft2).getByText('list of dishes')).toBeInTheDocument();
  });
});

function toSavedCard(id: number, draft: FlashcardDraft): Flashcard {
  return {
    id,
    term: draft.term,
    pronunciation: draft.pronunciation,
    meaning: draft.meaning,
    exampleSentence: draft.exampleSentence.trim() || null,
    exampleSentencePinyin: draft.exampleSentencePinyin.trim() || null,
    sentenceTranslation: draft.sentenceTranslation.trim() || null,
    notes: draft.notes.trim() || null,
    languageCode: 'zh-Hans',
    createdAt: '2026-12-16T00:00:00Z',
    updatedAt: '2026-12-16T00:00:00Z',
  };
}

describe('saving selected drafts and recovering from errors (A17, A18, A19, A20, A21)', () => {
  async function openLunchReview() {
    vi.mocked(generateFlashcardDrafts).mockResolvedValueOnce({ drafts: sampleDrafts });
    const user = show('/flashcards/generate');
    await user.type(await screen.findByRole('textbox', { name: 'What would you like to learn?' }), 'ordering lunch');
    await user.click(screen.getByRole('button', { name: 'Generate drafts' }));
    await screen.findByRole('heading', { name: 'Review drafts' });
    return user;
  }

  it('never sends a batch POST when editing either a checked or unchecked draft (A23)', async () => {
    const { createFlashcardsBatch: sendBatch } = await vi.importActual<typeof import('./services/api')>('./services/api');
    vi.mocked(createFlashcardsBatch).mockImplementation(sendBatch);
    const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async (path) => {
      if (path === '/api/csrf') return Response.json({ headerName: 'X-XSRF-TOKEN', token: 'test-token' });
      if (path === '/api/flashcards/batch') {
        return Response.json({ code: 'INTERNAL_ERROR', message: 'Test rejection', fieldErrors: {} }, { status: 500 });
      }
      throw new Error(`Unexpected API path: ${path}`);
    });
    vi.stubGlobal('fetch', fetch);
    try {
      const user = await openLunchReview();
      const include2 = screen.getByRole('checkbox', { name: 'Include draft 2' });
      const include3 = screen.getByRole('checkbox', { name: 'Include draft 3' });
      await user.click(include2);
      const compositionDefaults = [];
      for (const number of [2, 3]) {
        await user.click(screen.getByRole('button', { name: `Edit draft ${number}` }));
        const group = within(screen.getByRole('group', { name: `Draft ${number}` }));
        for (const label of ['Hanzi', 'Pinyin', 'English meaning']) {
          const field = group.getByRole('textbox', { name: label });
          await user.click(field);
          await user.keyboard('{Enter}');
          expect(field).toHaveFocus();
        }

        const hanzi = group.getByRole('textbox', { name: 'Hanzi' });
        await user.click(hanzi);
        const term = number === 2 ? '绿茶' : '白米饭';
        fireEvent.compositionStart(hanzi);
        compositionDefaults.push(fireEvent.keyDown(hanzi, { key: 'Enter', isComposing: true, keyCode: 229 }));
        fireEvent.compositionEnd(hanzi, { data: term });
        fireEvent.input(hanzi, { target: { value: term }, inputType: 'insertFromComposition' });
        expect(hanzi).toHaveValue(term);

        const notes = group.getByRole('textbox', { name: 'Notes' });
        await user.type(notes, 'first{Enter}second');
        expect(notes).toHaveValue('first\nsecond');
      }
      expect(fetch.mock.calls.filter(([path, init]) => path === '/api/flashcards/batch' && init?.method === 'POST')).toHaveLength(0);
      expect(compositionDefaults).toEqual([true, true]);
      expect(screen.getByRole('region', { name: 'Review drafts' })).toBeInTheDocument();
      for (const input of screen.getAllByRole<HTMLInputElement | HTMLTextAreaElement>('textbox')) {
        expect(input.form).toBeNull();
      }
      expect(include2).not.toBeChecked();
      expect(include3).toBeChecked();
      expect(screen.getByRole('status')).toHaveTextContent('2 of 3 selected · Nothing saved yet');
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it.each(['Enter', 'Space', 'pointer'])('activates only the native Save button with %s (A24)', async (activation) => {
    const user = await openLunchReview();
    const include2 = screen.getByRole('checkbox', { name: 'Include draft 2' });
    await user.click(include2);
    let rejectPending!: (error: Error) => void;
    vi.mocked(createFlashcardsBatch).mockReturnValueOnce(new Promise((_resolve, reject) => { rejectPending = reject; }));
    const save = screen.getByRole('button', { name: 'Save 2 cards' });
    const activate = () => activation === 'pointer' ? user.click(save) : user.keyboard(activation === 'Enter' ? '{Enter}' : ' ');
    save.focus();
    expect(save).toHaveFocus();
    await activate();
    expect(createFlashcardsBatch).toHaveBeenCalledExactlyOnceWith([
      expect.objectContaining({ term: '菜单' }),
      expect.objectContaining({ term: '米饭' }),
    ]);
    expect(save).toBeDisabled();
    await activate();
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);

    await act(async () => { rejectPending(new ApiError(500, 'INTERNAL_ERROR', 'Known rollback')); });
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 1' }));
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 3' }));
    expect(save).toBeDisabled();
    await user.click(save);
    fireEvent.submit(save.closest('form')!);
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);
    expect(screen.getByText('Select at least one draft to save.')).toBeInTheDocument();
  });

  it('maps snapshot validation errors to the visible draft, keeps edits and unselected items, and falls back for batch errors (A17)', async () => {
    const validationMessage = 'Enter the Pinyin for this word.';
    vi.mocked(createFlashcardsBatch)
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', {
        'items[1].pronunciation': validationMessage,
      }))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', {
        items: 'Choose between 1 and 5 flashcards to save.',
      }));

    const user = await openLunchReview();
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 2' }));

    await user.click(screen.getByRole('button', { name: 'Edit draft 1' }));
    const draft1Group = screen.getByRole('group', { name: 'Draft 1' });
    const draft1Meaning = within(draft1Group).getByRole('textbox', { name: 'English meaning' });
    await user.clear(draft1Meaning);
    await user.type(draft1Meaning, 'restaurant menu');

    await user.click(screen.getByRole('button', { name: 'Edit draft 3' }));
    const draft3Group = screen.getByRole('group', { name: 'Draft 3' });
    const draft3Pinyin = within(draft3Group).getByRole('textbox', { name: 'Pinyin' });
    await user.clear(draft3Pinyin);
    await user.click(screen.getByRole('button', { name: 'Edit draft 3' }));
    expect(within(draft3Group).queryByRole('textbox')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save 2 cards' }));

    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);
    expect(createFlashcardsBatch).toHaveBeenCalledWith([
      expect.objectContaining({ term: '菜单', pronunciation: 'càidān', meaning: 'restaurant menu' }),
      expect.objectContaining({ term: '米饭', pronunciation: '', meaning: 'cooked rice' }),
    ]);

    const expandedDraft3Pinyin = await within(draft3Group).findByRole('textbox', { name: 'Pinyin' });
    expect(screen.getByRole('button', { name: 'Edit draft 3' })).toHaveAttribute('aria-expanded', 'true');
    expect(expandedDraft3Pinyin).toHaveFocus();
    expect(expandedDraft3Pinyin).toHaveAttribute('aria-invalid', 'true');
    expect(expandedDraft3Pinyin).toHaveAccessibleDescription(expect.stringContaining(validationMessage));
    expect(within(draft3Group).getByText(validationMessage)).toBeInTheDocument();

    expect(screen.getByRole('checkbox', { name: 'Include draft 2' })).not.toBeChecked();
    expect(screen.getByRole('button', { name: 'Edit draft 2' })).toHaveAttribute('aria-expanded', 'false');
    expect(draft1Meaning).toHaveValue('restaurant menu');

    await user.type(expandedDraft3Pinyin, 'mǐfàn');
    expect(within(draft3Group).queryByText(validationMessage)).not.toBeInTheDocument();
    expect(expandedDraft3Pinyin).not.toHaveAttribute('aria-invalid');

    await user.click(screen.getByRole('button', { name: 'Save 2 cards' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No cards were added. Check your drafts and try again.');
    expect(draft1Meaning).toHaveValue('restaurant menu');
    expect(screen.getByRole('checkbox', { name: 'Include draft 2' })).not.toBeChecked();
  });

  it('saves only selected edited drafts once, returns to unfiltered collection, and announces plural and singular counts (A18)', async () => {
    const editedMenu: FlashcardDraft = {
      term: '菜单',
      pronunciation: 'càidān',
      meaning: 'menu',
      exampleSentence: '请给我看菜单。',
      exampleSentencePinyin: 'Qǐng gěi wǒ kàn càidān.',
      sentenceTranslation: 'Please let me see the menu.',
      notes: 'Useful at restaurants.',
    };
    const editedRice: FlashcardDraft = {
      term: '米饭',
      pronunciation: 'mǐfàn',
      meaning: 'steamed rice',
      exampleSentence: '我要一碗米饭。',
      exampleSentencePinyin: 'Wǒ yào yī wǎn mǐfàn.',
      sentenceTranslation: 'I want a bowl of rice.',
      notes: '',
    };
    const savedMenu = toSavedCard(2, editedMenu);
    const savedRice = toSavedCard(3, editedRice);

    vi.mocked(createFlashcardsBatch)
      .mockResolvedValueOnce({ items: [savedRice, savedMenu] })
      .mockResolvedValueOnce({ items: [savedMenu] });
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [savedRice, savedMenu, water], total: 3 });

    const user = await openLunchReview();
    await user.click(screen.getByRole('button', { name: 'Edit draft 2' }));
    const draft2Group = screen.getByRole('group', { name: 'Draft 2' });
    await user.clear(within(draft2Group).getByRole('textbox', { name: 'Hanzi' }));
    await user.clear(within(draft2Group).getByRole('textbox', { name: 'Pinyin' }));
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 2' }));

    await user.click(screen.getByRole('button', { name: 'Edit draft 3' }));
    const draft3Group = screen.getByRole('group', { name: 'Draft 3' });
    const draft3Meaning = within(draft3Group).getByRole('textbox', { name: 'English meaning' });
    await user.clear(draft3Meaning);
    await user.type(draft3Meaning, 'steamed rice');

    await user.click(screen.getByRole('button', { name: 'Save 2 cards' }));

    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);
    expect(createFlashcardsBatch).toHaveBeenCalledWith([editedMenu, editedRice]);
    expect(await screen.findByRole('heading', { name: 'My flashcards' })).toBeInTheDocument();
    expect(screen.getByText('2 flashcards added.')).toBeInTheDocument();
    expect(await screen.findByText('3 cards')).toBeInTheDocument();
    expect(listFlashcards).toHaveBeenLastCalledWith(expect.any(AbortSignal), '');
    expect(screen.getByRole('heading', { name: '米饭' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '菜单' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '茶' })).not.toBeInTheDocument();
    expect(createFlashcard).not.toHaveBeenCalled();

    // Singular count announcement: 1 flashcard added.
    vi.mocked(generateFlashcardDrafts).mockResolvedValueOnce({ drafts: [sampleDrafts[0]!] });
    vi.mocked(listFlashcards).mockResolvedValueOnce({ items: [savedMenu, water], total: 2 });
    await user.click(screen.getByRole('link', { name: 'Generate drafts' }));
    await user.type(await screen.findByRole('textbox', { name: 'What would you like to learn?' }), 'menu');
    await user.click(screen.getByRole('button', { name: 'Generate drafts' }));
    await screen.findByRole('heading', { name: 'Review drafts' });
    await user.click(screen.getByRole('button', { name: 'Save 1 card' }));
    expect(await screen.findByText('1 flashcard added.')).toBeInTheDocument();
    expect(await screen.findByText('2 cards')).toBeInTheDocument();
  });

  it('keeps uncertain outcome visible across edits and a later confirmed rollback or validation error (A25–A26)', async () => {
    const validationMessage = 'Enter the Pinyin for this word.';
    vi.mocked(createFlashcardsBatch)
      .mockRejectedValueOnce(new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable'))
      .mockRejectedValueOnce(new UnconfirmedWriteError())
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Known rollback'))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Check the highlighted fields.', {
        'items[1].pronunciation': validationMessage,
      }));

    const user = await openLunchReview();
    await user.click(screen.getByRole('button', { name: 'Edit draft 1' }));
    const meaning = within(screen.getByRole('group', { name: 'Draft 1' })).getByRole('textbox', { name: 'English meaning' });
    await user.clear(meaning);
    await user.type(meaning, 'edited menu');

    // Confirmed rejection: no Check collection link, drafts preserved, no AI call, no retry.
    await user.click(screen.getByRole('button', { name: 'Save 3 cards' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No cards were added. Check your drafts and try again.');
    expect(screen.queryByRole('link', { name: 'Check collection' })).not.toBeInTheDocument();
    expect(meaning).toHaveValue('edited menu');
    expect(generateFlashcardDrafts).toHaveBeenCalledTimes(1);
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);

    // Unconfirmed save: offers Check collection in a new tab and preserves edits.
    await user.click(screen.getByRole('button', { name: 'Save 3 cards' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      "We couldn't confirm the save. Check your collection before trying again.",
    );
    const checkLink = screen.getByRole('link', { name: 'Check collection' });
    expect(checkLink).toHaveAttribute('href', '/flashcards');
    expect(checkLink).toHaveAttribute('target', '_blank');
    expect(checkLink).toHaveAttribute('rel', 'noopener noreferrer');
    expect(checkLink).toHaveAttribute('aria-description', 'Opens in a new tab');
    expect(meaning).toHaveValue('edited menu');
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(2);

    function expectUnconfirmed() {
      expect(screen.getByRole('alert')).toHaveTextContent(/couldn't confirm.*check your collection/i);
      expect(screen.getByRole('status')).toHaveTextContent(/save not confirmed/i);
      expect(screen.getByRole('link', { name: 'Check collection' })).toBeVisible();
      expect(screen.queryByText(/nothing saved yet|no cards were added|flashcards? added\./i)).not.toBeInTheDocument();
    }
    expectUnconfirmed();

    // Edits and selection changes do not resolve a previous request's outcome.
    await user.type(meaning, ' (updated)');
    const include2 = screen.getByRole('checkbox', { name: 'Include draft 2' });
    await user.click(include2);
    expectUnconfirmed();
    expect(listFlashcards).not.toHaveBeenCalled();
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(2);

    const save = screen.getByRole('button', { name: 'Save 2 cards' });
    await user.click(save);
    expectUnconfirmed();
    expect(screen.getByRole('alert')).toHaveTextContent("The latest attempt didn't save any cards. We couldn't confirm the earlier save.");
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(3);
    await user.click(save);
    expectUnconfirmed();
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(4);
    const pinyin = within(screen.getByRole('group', { name: 'Draft 3' })).getByRole('textbox', { name: 'Pinyin' });
    expect(pinyin).toHaveFocus();
    expect(pinyin).toHaveAccessibleDescription(expect.stringContaining(validationMessage));
    expect(meaning).toHaveValue('edited menu (updated)');
    expect(include2).not.toBeChecked();
  });

  it('keeps a confirmed one-card save visible while retrying only an unfiltered collection read (A27)', async () => {
    vi.mocked(createFlashcardsBatch).mockResolvedValueOnce({ items: [water] });
    vi.mocked(listFlashcards)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ items: [water], total: 1 });
    const user = await openLunchReview();
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 2' }));
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 3' }));
    await user.click(screen.getByRole('button', { name: 'Save 1 card' }));
    expect(await screen.findByText('1 flashcard added.')).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load your flashcards.");
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: '水' })).toBeInTheDocument();
    expect(screen.getByText('1 flashcard added.')).toBeInTheDocument();
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);
    expect(listFlashcards).toHaveBeenCalledTimes(2);
    expect(vi.mocked(listFlashcards).mock.calls.map(([, query]) => query)).toEqual(['', '']);
  });

  it('freezes controls and prevents double save, handles 403 CSRF without auto-replay, and guards IME Enter inside draft editors (A20, A21)', async () => {
    let resolvePending!: (value: BatchCreateFlashcardsResponse) => void;
    vi.mocked(createFlashcardsBatch)
      .mockRejectedValueOnce(new ApiError(403, 'CSRF_INVALID', 'Invalid CSRF'))
      .mockReturnValueOnce(new Promise((resolve) => { resolvePending = resolve; }));

    const user = await openLunchReview();
    await user.click(screen.getByRole('button', { name: 'Edit draft 1' }));
    const draft1Group = screen.getByRole('group', { name: 'Draft 1' });
    const draft1Term = within(draft1Group).getByRole('textbox', { name: 'Hanzi' });

    // IME Enter composition inside open editor must not trigger save.
    fireEvent.compositionStart(draft1Term);
    fireEvent.keyDown(draft1Term, { key: 'Enter', isComposing: true });
    fireEvent.keyDown(draft1Term, { key: 'Enter', keyCode: 229 });
    fireEvent.compositionEnd(draft1Term, { data: '菜单' });
    expect(createFlashcardsBatch).not.toHaveBeenCalled();

    // 403 CSRF_INVALID does not auto-replay and keeps drafts intact.
    await user.click(screen.getByRole('button', { name: 'Save 3 cards' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('No cards were added. Check your drafts and try again.');
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(1);

    // Manual retry starts pending save: double submit sends once, controls are frozen.
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 2' }));
    await user.click(screen.getByRole('checkbox', { name: 'Include draft 3' }));
    const form = screen.getByRole('button', { name: 'Save 1 card' }).closest('form')!;
    fireEvent.submit(form);
    fireEvent.submit(form);
    expect(createFlashcardsBatch).toHaveBeenCalledTimes(2);

    const savingButton = screen.getByRole('button', { name: 'Saving…' });
    expect(savingButton).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Discard drafts' })).toBeDisabled();
    expect(screen.getByRole('checkbox', { name: 'Include draft 1' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Edit draft 1' })).toBeDisabled();
    expect(draft1Term).toHaveAttribute('readonly');

    await act(async () => {
      resolvePending({
        items: [toSavedCard(2, {
          term: '菜单',
          pronunciation: 'càidān',
          meaning: 'menu',
          exampleSentence: '',
          exampleSentencePinyin: '',
          sentenceTranslation: '',
          notes: '',
        })],
      });
    });
    expect(await screen.findByText('1 flashcard added.')).toBeInTheDocument();
  });
});
