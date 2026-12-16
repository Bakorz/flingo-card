import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const draft = {
  term: '学习', pronunciation: 'xuéxí', meaning: 'study', exampleSentence: '',
  exampleSentencePinyin: 'Wǒ měitiān xuéxí Zhōngwén.', sentenceTranslation: '', notes: '',
};
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status });
const csrf = (token: string) => json({ headerName: 'X-XSRF-TOKEN', token });
const created = (id: number, fields = draft) => ({
  ...fields,
  id,
  languageCode: 'zh-Hans',
  createdAt: '2026-12-16T00:00:00Z',
  updatedAt: '2026-12-16T00:00:00Z',
  exampleSentence: fields.exampleSentence || null,
  exampleSentencePinyin: fields.exampleSentencePinyin || null,
  sentenceTranslation: fields.sentenceTranslation || null,
  notes: fields.notes || null,
});
const secondDraft = { ...draft, term: '水', pronunciation: 'shuǐ', meaning: 'water' };

beforeEach(() => vi.resetModules());
afterEach(() => vi.unstubAllGlobals());

describe('API client', () => {
  it('encodes literal Unicode, separators and wildcards in search without adding a parameter to Study reads', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ items: [], total: 3 }))
      .mockResolvedValueOnce(json({ items: [], total: 0 }));
    vi.stubGlobal('fetch', fetch);
    const { listFlashcards } = await import('./api');
    const signal = new AbortController().signal;
    const query = '学 lǜ+%_&=';
    await expect(listFlashcards(signal, query)).resolves.toEqual({ items: [], total: 3 });
    expect(fetch.mock.calls[0]).toEqual([
      '/api/flashcards?q=%E5%AD%A6+l%C7%9C%2B%25_%26%3D', expect.objectContaining({ signal }),
    ]);
    await listFlashcards(signal);
    expect(fetch.mock.calls[1]?.[0]).toBe('/api/flashcards');
  });

  it('bootstraps Cookie CSRF, maps rejection, and refreshes only on a new manual write', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('old-token'))
      .mockResolvedValueOnce(json({ code: 'CSRF_INVALID', message: 'Try again.', fieldErrors: {} }, 403))
      .mockResolvedValueOnce(csrf('new-token'))
      .mockResolvedValueOnce(json({ id: 1 }, 201));
    vi.stubGlobal('fetch', fetch);
    const { createFlashcard } = await import('./api');
    await expect(createFlashcard(draft)).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[0]).toEqual(['/api/csrf', expect.objectContaining({ credentials: 'same-origin', cache: 'no-store' })]);
    expect(new Headers(fetch.mock.calls[1]![1]?.headers).get('X-XSRF-TOKEN')).toBe('old-token');
    expect(fetch.mock.calls[1]![1]?.body).toBe(JSON.stringify(draft));
    await expect(createFlashcard(draft)).resolves.toEqual({ id: 1 });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(new Headers(fetch.mock.calls[3]![1]?.headers).get('X-XSRF-TOKEN')).toBe('new-token');
  });

  it('maps a lost POST response to an unconfirmed write without retrying', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(csrf('token')).mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', fetch);
    const { createFlashcard, UnconfirmedWriteError } = await import('./api');
    await expect(createFlashcard(draft)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('reads a card and uses the shared CSRF token for PUT and bodyless DELETE', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ id: 42 }))
      .mockResolvedValueOnce(csrf('token'))
      .mockResolvedValueOnce(json({ id: 42, exampleSentencePinyin: null }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);
    const { getFlashcard, updateFlashcard, deleteFlashcard } = await import('./api');
    const signal = new AbortController().signal;
    await expect(getFlashcard('42', signal)).resolves.toEqual({ id: 42 });
    const updated = { ...draft, exampleSentencePinyin: '' };
    await expect(updateFlashcard('42', updated)).resolves.toEqual({ id: 42, exampleSentencePinyin: null });
    await expect(deleteFlashcard(42)).resolves.toBeUndefined();
    const [read, bootstrap, put, remove] = fetch.mock.calls;
    expect(read).toEqual(['/api/flashcards/42', expect.objectContaining({ signal })]);
    expect(bootstrap?.[0]).toBe('/api/csrf');
    expect(put).toEqual(['/api/flashcards/42', expect.objectContaining({ method: 'PUT', body: JSON.stringify(updated) })]);
    expect(remove).toEqual(['/api/flashcards/42', expect.objectContaining({ method: 'DELETE', body: undefined })]);
    for (const call of [put, remove]) expect(new Headers(call?.[1]?.headers).get('X-XSRF-TOKEN')).toBe('token');
  });

  it('does not call POST at all when CSRF bootstrap fails', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', fetch);
    const { createFlashcard, UnconfirmedWriteError } = await import('./api');
    const error = await createFlashcard(draft).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads AI status without caching', async () => {
    const enabled = { enabled: true, provider: 'DeepSeek', notice: 'Notice', maxPromptLength: 500 };
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json({ enabled: false }))
      .mockResolvedValueOnce(json(enabled));
    vi.stubGlobal('fetch', fetch);
    const { getAiStatus } = await import('./api');
    const signal = new AbortController().signal;
    await expect(getAiStatus(signal)).resolves.toEqual({ enabled: false });
    await expect(getAiStatus(signal)).resolves.toEqual(enabled);
    expect(fetch.mock.calls[0]).toEqual([
      '/api/ai/status',
      expect.objectContaining({ signal, cache: 'no-store', credentials: 'same-origin' }),
    ]);
  });

  it('sends CSRF and prompt to /api/ai/generate with no-store and refreshes CSRF only on manual retry', async () => {
    const drafts = [{ term: '菜单', pronunciation: 'càidān', meaning: 'menu' }];
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('old-token'))
      .mockResolvedValueOnce(json({ code: 'CSRF_INVALID', message: 'Try again.', fieldErrors: {} }, 403))
      .mockResolvedValueOnce(csrf('new-token'))
      .mockResolvedValueOnce(json({ drafts }));
    vi.stubGlobal('fetch', fetch);
    const { generateFlashcardDrafts } = await import('./api');
    const signal = new AbortController().signal;
    await expect(generateFlashcardDrafts('ordering lunch', signal)).rejects.toMatchObject({
      status: 403,
      code: 'CSRF_INVALID',
    });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual([
      '/api/ai/generate',
      expect.objectContaining({
        method: 'POST',
        cache: 'no-store',
        signal,
        body: JSON.stringify({ prompt: 'ordering lunch' }),
      }),
    ]);
    const firstHeaders = new Headers(fetch.mock.calls[1]![1]?.headers);
    expect(firstHeaders.get('X-XSRF-TOKEN')).toBe('old-token');
    expect(firstHeaders.get('Content-Type')).toBe('application/json');

    await expect(generateFlashcardDrafts('ordering lunch', signal)).resolves.toEqual({ drafts });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(new Headers(fetch.mock.calls[3]![1]?.headers).get('X-XSRF-TOKEN')).toBe('new-token');
  });

  it('throws original network, abort, and 503 errors from generateFlashcardDrafts without UnconfirmedWriteError', async () => {
    const abortError = new DOMException('Aborted', 'AbortError');
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('token'))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(json({ code: 'AI_UNAVAILABLE', message: 'Unavailable', fieldErrors: {} }, 503))
      .mockRejectedValueOnce(abortError);
    vi.stubGlobal('fetch', fetch);
    const { ApiError, UnconfirmedWriteError, generateFlashcardDrafts } = await import('./api');

    const networkError = await generateFlashcardDrafts('lunch').catch((failure: unknown) => failure);
    expect(networkError).toBeInstanceOf(TypeError);
    expect(networkError).not.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(2);

    const unavailableError = await generateFlashcardDrafts('lunch').catch((failure: unknown) => failure);
    expect(unavailableError).toBeInstanceOf(ApiError);
    expect(unavailableError).toMatchObject({ status: 503, code: 'AI_UNAVAILABLE' });
    expect(unavailableError).not.toBeInstanceOf(UnconfirmedWriteError);

    const aborted = await generateFlashcardDrafts('lunch').catch((failure: unknown) => failure);
    expect(aborted).toBe(abortError);
    expect(aborted).not.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('sends Cookie CSRF and { items } to /api/flashcards/batch and returns { items } on 201', async () => {
    const createdItems = [created(10), created(11, secondDraft)];
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('batch-token'))
      .mockResolvedValueOnce(json({ items: createdItems }, 201));
    vi.stubGlobal('fetch', fetch);
    const { createFlashcardsBatch } = await import('./api');

    await expect(createFlashcardsBatch([draft, secondDraft])).resolves.toEqual({ items: createdItems });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual([
      '/api/flashcards/batch',
      expect.objectContaining({
        method: 'POST',
        credentials: 'same-origin',
        redirect: 'error',
        body: JSON.stringify({ items: [draft, secondDraft] }),
      }),
    ]);
    const headers = new Headers(fetch.mock.calls[1]![1]?.headers);
    expect(headers.get('X-XSRF-TOKEN')).toBe('batch-token');
    expect(headers.get('Content-Type')).toBe('application/json');
  });

  it.each([
    ['bodyless 204', () => new Response(null, { status: 204 })],
    ['unexpected 200 with a valid body', () => json({ items: [created(10), created(11, secondDraft)] })],
    ['unreadable 201 JSON', () => new Response('{', { status: 201 })],
    ['missing items', () => json({}, 201)],
    ['non-array items', () => json({ items: { length: 2 } }, 201)],
    ['empty items', () => json({ items: [] }, 201)],
    ['too few items', () => json({ items: [created(10)] }, 201)],
    ['too many items', () => json({ items: [created(10), created(11, secondDraft), created(12)] }, 201)],
    ['null item', () => json({ items: [created(10), null] }, 201)],
    ['missing ID', () => json({ items: [created(10), { ...created(11, secondDraft), id: undefined }] }, 201)],
    ['string ID', () => json({ items: [created(10), { ...created(11, secondDraft), id: '11' }] }, 201)],
    ['invalid numeric ID', () => json({ items: [created(10), created(0, secondDraft)] }, 201)],
    ['duplicate IDs', () => json({ items: [created(10), created(10, secondDraft)] }, 201)],
    ['incomplete card', () => json({ items: [created(10), { id: 11 }] }, 201)],
  ])('treats %s as an unconfirmed batch without replaying the POST', async (_label, receipt) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('batch-token'))
      .mockResolvedValueOnce(receipt());
    vi.stubGlobal('fetch', fetch);
    const { UnconfirmedWriteError, createFlashcardsBatch } = await import('./api');

    await expect(createFlashcardsBatch([draft, secondDraft])).rejects.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(fetch.mock.calls[1]).toEqual(['/api/flashcards/batch', expect.objectContaining({ method: 'POST' })]);
  });

  it.each([[500, 'INTERNAL_ERROR'], [503, 'DATABASE_UNAVAILABLE']])(
    'keeps backend rejection %i %s separate from unconfirmed writes', async (status, code) => {
      const fetch = vi.fn<typeof globalThis.fetch>()
        .mockResolvedValueOnce(csrf('batch-token'))
        .mockResolvedValueOnce(json({ code, message: 'The write was rejected.', fieldErrors: {} }, status));
      vi.stubGlobal('fetch', fetch);
      const { ApiError, createFlashcardsBatch } = await import('./api');

      await expect(createFlashcardsBatch([draft, secondDraft])).rejects.toBeInstanceOf(ApiError);
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it.each([
    [502, 'UPSTREAM_FAILURE', 'Gateway did not get a response.'],
    [502, 'INTERNAL_ERROR', 'Gateway did not get a response.'],
    [500, 'INTERNAL_ERROR', undefined],
    [408, 'REQUEST_TIMEOUT', 'Request timed out.'],
  ])('does not mistake an unexpected response (%i %s %s) for a rejected batch', async (status, code, message) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('batch-token'))
      .mockResolvedValueOnce(json({ code, message, fieldErrors: {} }, status));
    vi.stubGlobal('fetch', fetch);
    const { UnconfirmedWriteError, createFlashcardsBatch } = await import('./api');

    await expect(createFlashcardsBatch([draft, secondDraft])).rejects.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('maps 400 VALIDATION_ERROR with indexed fieldErrors on createFlashcardsBatch to ApiError', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('batch-token'))
      .mockResolvedValueOnce(json({
        code: 'VALIDATION_ERROR',
        message: 'Check the highlighted fields.',
        fieldErrors: { 'items[1].pronunciation': 'Enter the Pinyin for this word.' },
      }, 400));
    vi.stubGlobal('fetch', fetch);
    const { ApiError, UnconfirmedWriteError, createFlashcardsBatch } = await import('./api');

    const error = await createFlashcardsBatch([draft, { ...draft, pronunciation: '' }]).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).not.toBeInstanceOf(UnconfirmedWriteError);
    expect(error).toMatchObject({
      status: 400,
      code: 'VALIDATION_ERROR',
      fieldErrors: { 'items[1].pronunciation': 'Enter the Pinyin for this word.' },
    });
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('clears cached CSRF on batch 403 without auto-replaying and refreshes on the next manual attempt', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('old-batch-token'))
      .mockResolvedValueOnce(json({ code: 'CSRF_INVALID', message: 'Try again.', fieldErrors: {} }, 403))
      .mockResolvedValueOnce(csrf('new-batch-token'))
      .mockResolvedValueOnce(json({ items: [created(10)] }, 201));
    vi.stubGlobal('fetch', fetch);
    const { createFlashcardsBatch } = await import('./api');

    await expect(createFlashcardsBatch([draft])).rejects.toMatchObject({ status: 403, code: 'CSRF_INVALID' });
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(new Headers(fetch.mock.calls[1]![1]?.headers).get('X-XSRF-TOKEN')).toBe('old-batch-token');

    await expect(createFlashcardsBatch([draft])).resolves.toEqual({ items: [created(10)] });
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(new Headers(fetch.mock.calls[3]![1]?.headers).get('X-XSRF-TOKEN')).toBe('new-batch-token');
  });

  it('throws UnconfirmedWriteError on batch network drops and non-JSON 5xx failures without retrying', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('batch-token'))
      .mockRejectedValueOnce(new TypeError('offline'))
      .mockResolvedValueOnce(new Response('Bad Gateway', { status: 502 }))
      .mockResolvedValueOnce(new Response('Service Unavailable', { status: 503 }));
    vi.stubGlobal('fetch', fetch);
    const { UnconfirmedWriteError, createFlashcardsBatch } = await import('./api');

    await expect(createFlashcardsBatch([draft])).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(createFlashcardsBatch([draft])).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(createFlashcardsBatch([draft])).rejects.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(4);
  });

  it('does not call POST /api/flashcards/batch or throw UnconfirmedWriteError when CSRF bootstrap fails', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>().mockRejectedValueOnce(new TypeError('offline'));
    vi.stubGlobal('fetch', fetch);
    const { UnconfirmedWriteError, createFlashcardsBatch } = await import('./api');

    const error = await createFlashcardsBatch([draft]).catch((failure: unknown) => failure);
    expect(error).toBeInstanceOf(TypeError);
    expect(error).not.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reads /api/organization and rejects malformed payloads', async () => {
    const valid = {
      folders: [{ id: 1, name: 'HSK 1' }],
      decks: [{ id: 10, name: 'Lesson 1', folderId: 1 }],
      categories: [{ id: 20, name: 'Drinks' }],
      assignments: [{ flashcardId: 5, deckId: 10, categoryIds: [20] }],
    };
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(json(valid))
      .mockResolvedValueOnce(json({ folders: [] }));
    vi.stubGlobal('fetch', fetch);
    const { getOrganization } = await import('./api');
    const signal = new AbortController().signal;

    await expect(getOrganization(signal)).resolves.toEqual(valid);
    expect(fetch.mock.calls[0]).toEqual(['/api/organization', expect.objectContaining({ signal })]);
    await expect(getOrganization(signal)).rejects.toThrow('Invalid organization response.');
  });

  it('validates strict receipts for Sprint 3 group writes without replaying uncertain outcomes', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('org-token'))
      .mockResolvedValueOnce(json({ id: 1, name: 'HSK 1' }, 201))
      .mockResolvedValueOnce(json({ id: 2, name: 'Lesson 1', folderId: null }, 200))
      .mockResolvedValueOnce(new Response(null, { status: 204 }))
      .mockResolvedValueOnce(json({ deleted: true }, 200))
      .mockResolvedValueOnce({ status: 204, ok: true, text: async () => 'unexpected-body' } as unknown as Response)
      .mockResolvedValueOnce(json({ id: 99, name: 'Mismatch' }, 200))
      .mockResolvedValueOnce(json({ code: 'NAME_CONFLICT', message: 'Duplicate', fieldErrors: { name: 'Already exists.' } }, 409))
      .mockResolvedValueOnce(json({ code: 'NOT_FOUND', message: 'Missing', fieldErrors: {} }, 404));
    vi.stubGlobal('fetch', fetch);
    const {
      ApiError,
      UnconfirmedWriteError,
      createFolder,
      deleteDeck,
      updateCategory,
      updateDeck,
    } = await import('./api');

    await expect(createFolder('HSK 1')).resolves.toEqual({ id: 1, name: 'HSK 1' });
    expect(fetch.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ redirect: 'error', method: 'POST' }));
    await expect(updateDeck(2, 'Lesson 1', null)).resolves.toEqual({ id: 2, name: 'Lesson 1', folderId: null });
    await expect(deleteDeck(2)).resolves.toBeUndefined();
    await expect(deleteDeck(2)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(deleteDeck(2)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(updateCategory(1, 'Mismatch')).rejects.toBeInstanceOf(UnconfirmedWriteError);

    const conflict = await createFolder('HSK 1').catch((e: unknown) => e);
    expect(conflict).toBeInstanceOf(ApiError);
    expect(conflict).toMatchObject({ status: 409, code: 'NAME_CONFLICT', fieldErrors: { name: 'Already exists.' } });

    const missing = await updateDeck(999, 'Lesson 1', null).catch((e: unknown) => e);
    expect(missing).toBeInstanceOf(ApiError);
    expect(missing).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(fetch).toHaveBeenCalledTimes(9);
  });

  it('validates PUT /api/flashcards/{id}/organization receipts and handles unconfirmed outcomes', async () => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('assign-token'))
      .mockResolvedValueOnce(json({ flashcardId: 5, deckId: 10, categoryIds: [20, 21] }, 200))
      .mockResolvedValueOnce(json({ flashcardId: 6, deckId: 10, categoryIds: [20] }, 200))
      .mockResolvedValueOnce(json({ flashcardId: 5, deckId: 10, categoryIds: [20, 20] }, 200))
      .mockResolvedValueOnce(json({ code: 'NOT_FOUND', message: 'Missing', fieldErrors: {} }, 404));
    vi.stubGlobal('fetch', fetch);
    const { ApiError, UnconfirmedWriteError, updateFlashcardOrganization } = await import('./api');

    await expect(updateFlashcardOrganization(5, { deckId: 10, categoryIds: [21, 20] }))
      .resolves.toEqual({ flashcardId: 5, deckId: 10, categoryIds: [20, 21] });
    expect(fetch.mock.calls[1]?.[1]).toEqual(expect.objectContaining({ method: 'PUT', redirect: 'error' }));
    await expect(updateFlashcardOrganization(5, { deckId: 10, categoryIds: [20] }))
      .rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(updateFlashcardOrganization(5, { deckId: 10, categoryIds: [20] }))
      .rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(updateFlashcardOrganization(5, { deckId: 999, categoryIds: [] }))
      .rejects.toBeInstanceOf(ApiError);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('allows Unicode whitespace names in GET /api/organization while strictly rejecting empty, non-string, ISO controls, bad IDs, duplicates, and missing arrays', async () => {
    const unicodeOrg = {
      folders: [{ id: 1, name: '\u00A0' }, { id: 2, name: 'HSK 1' }],
      decks: [{ id: 10, name: '\u202F', folderId: 1 }, { id: 11, name: '\u3000', folderId: null }],
      categories: [{ id: 20, name: '\uFEFF' }],
      assignments: [{ flashcardId: 5, deckId: 10, categoryIds: [20] }],
    };
    const malformedPayloads: unknown[] = [
      { ...unicodeOrg, folders: [{ id: 1, name: '' }] },
      { ...unicodeOrg, decks: [{ id: 10, name: null, folderId: 1 }] },
      { ...unicodeOrg, categories: [{ id: 20, name: 123 }] },
      { ...unicodeOrg, folders: [{ id: 1, name: '\t' }] },
      { ...unicodeOrg, decks: [{ id: 10, name: 'Lesson\n1', folderId: 1 }] },
      { ...unicodeOrg, categories: [{ id: 20, name: '\u0085' }] },
      { ...unicodeOrg, folders: [{ id: 0, name: 'HSK 1' }] },
      { ...unicodeOrg, decks: [{ id: 10, name: 'Lesson 1', folderId: 0 }] },
      { ...unicodeOrg, assignments: [{ flashcardId: -1, deckId: 10, categoryIds: [] }] },
      { ...unicodeOrg, assignments: [{ flashcardId: 5, deckId: 10, categoryIds: [20, 20] }] },
      { folders: [], decks: [], categories: [] },
    ];
    const fetch = vi.fn<typeof globalThis.fetch>().mockResolvedValueOnce(json(unicodeOrg));
    for (const payload of malformedPayloads) {
      fetch.mockResolvedValueOnce(json(payload));
    }
    vi.stubGlobal('fetch', fetch);
    const { getOrganization } = await import('./api');

    await expect(getOrganization()).resolves.toEqual(unicodeOrg);
    for (let index = 0; index < malformedPayloads.length; index += 1) {
      await expect(getOrganization()).rejects.toThrow('Invalid organization response.');
    }
  });

  it.each([
    '',
    '   ',
    '\u00A0',
    '\u202F',
    '\u3000',
    '\uFEFF',
    ' \u00A0\uFEFF ',
    '\t',
    '\n',
    '\u0085',
    'HSK\t1',
    'HSK\u00851',
  ])('rejects blank and ISO control group write receipt %j with UnconfirmedWriteError', async (badName) => {
    const fetch = vi.fn<typeof globalThis.fetch>()
      .mockResolvedValueOnce(csrf('strict-token'))
      .mockResolvedValueOnce(json({ id: 1, name: badName }, 201))
      .mockResolvedValueOnce(json({ id: 1, name: badName }, 200))
      .mockResolvedValueOnce(json({ id: 10, name: badName, folderId: null }, 201))
      .mockResolvedValueOnce(json({ id: 10, name: badName, folderId: null }, 200))
      .mockResolvedValueOnce(json({ id: 20, name: badName }, 201))
      .mockResolvedValueOnce(json({ id: 20, name: badName }, 200));
    vi.stubGlobal('fetch', fetch);
    const {
      UnconfirmedWriteError,
      createCategory,
      createDeck,
      createFolder,
      updateCategory,
      updateDeck,
      updateFolder,
    } = await import('./api');

    await expect(createFolder(badName)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(updateFolder(1, badName)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(createDeck(badName, null)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(updateDeck(10, badName, null)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(createCategory(badName)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    await expect(updateCategory(20, badName)).rejects.toBeInstanceOf(UnconfirmedWriteError);
    expect(fetch).toHaveBeenCalledTimes(7);
  });
});
