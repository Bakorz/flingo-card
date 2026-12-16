import type {
  AiStatus,
  BatchCreateFlashcardsResponse,
  Flashcard,
  FlashcardDraft,
  FlashcardList,
  GenerateDraftsResponse,
} from '../types/flashcard';

type CsrfToken = { headerName: string; token: string };
let csrfBootstrap: Promise<CsrfToken> | undefined;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly fieldErrors: Record<string, string | undefined> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

// The server may have committed a write even when its response never arrived.
export class UnconfirmedWriteError extends Error {}

export const cardNotFound = 'This card is no longer in your collection.';

async function request<T>(
  path: `/api/${string}`,
  init: RequestInit = {},
  decode: (response: Response) => Promise<T> = readResponse<T>,
): Promise<T> {
  const headers = new Headers(init.headers);
  headers.set('Accept', 'application/json');
  const response = await fetch(path, { ...init, headers, credentials: 'same-origin' });
  return decode(response);
}

async function readResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    throw new ApiError(
      response.status,
      typeof error?.code === 'string' ? error.code : 'HTTP_ERROR',
      typeof error?.message === 'string' ? error.message : 'The request failed.',
      error?.fieldErrors ?? {},
    );
  }
  if (response.status === 204) return undefined as T;
  return response.json() as Promise<T>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isCreatedCard(value: unknown): value is Flashcard {
  if (!isRecord(value) || typeof value.id !== 'number' || !Number.isSafeInteger(value.id) || value.id <= 0) {
    return false;
  }
  return ['term', 'pronunciation', 'meaning', 'languageCode', 'createdAt', 'updatedAt']
    .every((key) => isNonBlankText(value[key]))
    && ['exampleSentence', 'exampleSentencePinyin', 'sentenceTranslation', 'notes']
      .every((key) => value[key] === null || typeof value[key] === 'string');
}

async function readBatchReceipt(response: Response, submittedCount: number): Promise<BatchCreateFlashcardsResponse> {
  if (response.status === 403) {
    // A refusal invalidates the token for the next deliberate try, never for an automatic retry.
    return readResponse(response);
  }
  if (response.status !== 201) {
    // Only documented backend status/code pairs prove the batch was rejected or rolled back.
    const { status } = response;
    if (status === 400 || status === 500 || status === 503) {
      const error: unknown = await response.json();
      if (isRecord(error)) {
        const { code, message, fieldErrors } = error;
        if (isNonBlankText(message) && isRecord(fieldErrors)
          && Object.values(fieldErrors).every((field) => typeof field === 'string')
          && ((status === 400 && (code === 'VALIDATION_ERROR' || code === 'INVALID_REQUEST'))
            || (status === 500 && code === 'INTERNAL_ERROR')
            || (status === 503 && code === 'DATABASE_UNAVAILABLE'))) {
          throw new ApiError(status, code, message, fieldErrors as Record<string, string>);
        }
      }
    }
    throw new Error('Unexpected batch response.');
  }

  const receipt: unknown = await response.json();
  const created = isRecord(receipt) ? receipt.items : undefined;
  if (!Array.isArray(created) || created.length === 0 || created.length !== submittedCount
    || !created.every(isCreatedCard) || new Set(created.map((card) => card.id)).size !== created.length) {
    throw new Error('Invalid batch receipt.');
  }
  return { items: created };
}

async function csrfToken() {
  // Share in-flight bootstraps; concurrent requests must not mint different cookies.
  csrfBootstrap ??= request<CsrfToken>('/api/csrf', { cache: 'no-store' }).then((token) => {
    if (token.headerName !== 'X-XSRF-TOKEN' || typeof token.token !== 'string' || !token.token) {
      throw new Error('Invalid CSRF bootstrap response.');
    }
    return token;
  });
  const pending = csrfBootstrap;
  try {
    return await pending;
  } catch (error) {
    if (csrfBootstrap === pending) csrfBootstrap = undefined;
    throw error;
  }
}

export function listFlashcards(signal?: AbortSignal, query = '') {
  const params = new URLSearchParams();
  if (query) params.set('q', query);
  return request<FlashcardList>(query ? `/api/flashcards?${params}` : '/api/flashcards', { signal });
}

function flashcardPath(id: string | number): `/api/flashcards/${string}` {
  return `/api/flashcards/${encodeURIComponent(id)}`;
}

export function getFlashcard(id: string, signal?: AbortSignal) {
  return request<Flashcard>(flashcardPath(id), { signal });
}

export function createFlashcard(draft: FlashcardDraft) {
  return write<Flashcard>('/api/flashcards', 'POST', draft);
}

export function createFlashcardsBatch(items: readonly FlashcardDraft[]) {
  const submittedCount = items.length;
  return write('/api/flashcards/batch', 'POST', { items }, {
    redirect: 'error',
    decode: (response) => readBatchReceipt(response, submittedCount),
  });
}

export function updateFlashcard(id: string, draft: FlashcardDraft) {
  return write<Flashcard>(flashcardPath(id), 'PUT', draft);
}

export function deleteFlashcard(id: number) {
  return write<void>(flashcardPath(id), 'DELETE');
}

export function getAiStatus(signal?: AbortSignal) {
  return request<AiStatus>('/api/ai/status', { signal, cache: 'no-store' });
}

export async function generateFlashcardDrafts(prompt: string, signal?: AbortSignal) {
  const { headerName, token } = await csrfToken();
  try {
    return await request<GenerateDraftsResponse>('/api/ai/generate', {
      method: 'POST',
      headers: { [headerName]: token, 'Content-Type': 'application/json' },
      cache: 'no-store',
      signal,
      body: JSON.stringify({ prompt }),
    });
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      await clearCsrfIfUnchanged(token);
    }
    throw error;
  }
}

async function clearCsrfIfUnchanged(expectedToken: string) {
  // Do not invalidate a new token another manual retry has already requested.
  const cached = csrfBootstrap;
  const current = await cached?.catch(() => undefined);
  if (current?.token === expectedToken && csrfBootstrap === cached) csrfBootstrap = undefined;
}

async function write<T>(
  path: `/api/${string}`,
  method: 'POST' | 'PUT' | 'DELETE',
  body?: unknown,
  options?: { redirect: RequestRedirect; decode: (response: Response) => Promise<T> },
) {
  const { headerName, token } = await csrfToken();
  const headers = new Headers({ [headerName]: token });
  if (body !== undefined) headers.set('Content-Type', 'application/json');
  try {
    return await request<T>(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      ...(options && { redirect: options.redirect }),
    }, options?.decode);
  } catch (error) {
    if (error instanceof ApiError && error.status === 403) {
      await clearCsrfIfUnchanged(token);
    }
    if (!(error instanceof ApiError) || (error.status >= 500 && error.code === 'HTTP_ERROR')) {
      throw new UnconfirmedWriteError('The flashcard write could not be confirmed.', { cause: error });
    }
    throw error;
  }
}
