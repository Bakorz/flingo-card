import type {
  AiStatus,
  BatchCreateFlashcardsResponse,
  Flashcard,
  FlashcardDraft,
  FlashcardList,
  GenerateDraftsResponse,
} from '../types/flashcard';
import type {
  Category,
  Deck,
  FlashcardAssignment,
  Folder,
  OrganizationData,
} from '../types/organization';
import { isReadableGroupName, isValidGroupName } from '../utils/organization';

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

function isPositiveSafeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

function isNonBlankText(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

function isStringRecord(value: unknown): value is Record<string, string> {
  return isRecord(value) && Object.values(value).every((field) => typeof field === 'string');
}

function isCreatedCard(value: unknown): value is Flashcard {
  if (!isRecord(value) || !isPositiveSafeInt(value.id)) {
    return false;
  }
  return ['term', 'pronunciation', 'meaning', 'languageCode', 'createdAt', 'updatedAt']
    .every((key) => isNonBlankText(value[key]))
    && ['exampleSentence', 'exampleSentencePinyin', 'sentenceTranslation', 'notes']
      .every((key) => value[key] === null || typeof value[key] === 'string');
}

function isFolder(value: unknown): value is Folder {
  return isRecord(value) && isPositiveSafeInt(value.id) && isValidGroupName(value.name);
}

function isDeck(value: unknown): value is Deck {
  return isRecord(value)
    && isPositiveSafeInt(value.id)
    && isValidGroupName(value.name)
    && (value.folderId === null || isPositiveSafeInt(value.folderId));
}

function isCategory(value: unknown): value is Category {
  return isRecord(value) && isPositiveSafeInt(value.id) && isValidGroupName(value.name);
}

function isReadableFolder(value: unknown): value is Folder {
  return isRecord(value) && isPositiveSafeInt(value.id) && isReadableGroupName(value.name);
}

function isReadableDeck(value: unknown): value is Deck {
  return isRecord(value)
    && isPositiveSafeInt(value.id)
    && isReadableGroupName(value.name)
    && (value.folderId === null || isPositiveSafeInt(value.folderId));
}

function isReadableCategory(value: unknown): value is Category {
  return isRecord(value) && isPositiveSafeInt(value.id) && isReadableGroupName(value.name);
}

function isAssignment(value: unknown): value is FlashcardAssignment {
  return isRecord(value)
    && isPositiveSafeInt(value.flashcardId)
    && (value.deckId === null || isPositiveSafeInt(value.deckId))
    && Array.isArray(value.categoryIds)
    && value.categoryIds.every(isPositiveSafeInt)
    && new Set(value.categoryIds).size === value.categoryIds.length;
}

function hasReadableCardSetVersion(value: Record<string, unknown>): boolean {
  return value.cardSetVersion === undefined
    || (typeof value.cardSetVersion === 'string' && /^[0-9a-f]{64}$/.test(value.cardSetVersion));
}

function isOrganizationData(value: unknown): value is OrganizationData {
  return isRecord(value)
    && hasReadableCardSetVersion(value)
    && Array.isArray(value.folders) && value.folders.every(isReadableFolder)
    && Array.isArray(value.decks) && value.decks.every(isReadableDeck)
    && Array.isArray(value.categories) && value.categories.every(isReadableCategory)
    && Array.isArray(value.assignments) && value.assignments.every(isAssignment);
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
        if (isNonBlankText(message) && isStringRecord(fieldErrors)
          && ((status === 400 && (code === 'VALIDATION_ERROR' || code === 'INVALID_REQUEST'))
            || (status === 500 && code === 'INTERNAL_ERROR')
            || (status === 503 && code === 'DATABASE_UNAVAILABLE'))) {
          throw new ApiError(status, code, message, fieldErrors);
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

async function throwIfDocumentedOrganizationError(
  response: Response,
  options: { allowConflict?: boolean; allowNotFound?: boolean },
): Promise<never> {
  const { status } = response;
  if (status === 400 || status === 403 || status === 404 || status === 409 || status === 500 || status === 503) {
    const error: unknown = await response.json();
    if (isRecord(error)) {
      const { code, message, fieldErrors } = error;
      if (isNonBlankText(message) && isStringRecord(fieldErrors)
        && ((status === 400 && (code === 'VALIDATION_ERROR' || code === 'INVALID_REQUEST'))
          || (status === 403 && code === 'CSRF_INVALID')
          || (options.allowNotFound && status === 404 && code === 'NOT_FOUND')
          || (options.allowConflict && status === 409 && code === 'NAME_CONFLICT')
          || (status === 500 && code === 'INTERNAL_ERROR')
          || (status === 503 && code === 'DATABASE_UNAVAILABLE'))) {
        throw new ApiError(status, code, message, fieldErrors);
      }
    }
  }
  throw new Error('Unexpected organization write response.');
}

async function readOrganizationReceipt<T>(
  response: Response,
  expectedStatus: 200 | 201,
  validate: (value: unknown) => value is T,
  errorOptions: { allowConflict?: boolean; allowNotFound?: boolean },
): Promise<T> {
  if (response.status !== expectedStatus) {
    return throwIfDocumentedOrganizationError(response, errorOptions);
  }
  const receipt: unknown = await response.json();
  if (!validate(receipt)) {
    throw new Error('Invalid organization write receipt.');
  }
  return receipt;
}

async function readOrganizationDeleteReceipt(response: Response): Promise<void> {
  if (response.status !== 204) {
    return throwIfDocumentedOrganizationError(response, { allowNotFound: true });
  }
  const body = await response.text();
  if (body.length > 0) {
    throw new Error('Unexpected response body on 204 deletion.');
  }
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
  return request<FlashcardList>(query ? `/api/flashcards?${params}` : '/api/flashcards', { signal }, async (response) => {
    const data = await readResponse<FlashcardList>(response);
    if (!isRecord(data) || !hasReadableCardSetVersion(data)) {
      throw new Error('Invalid collection response.');
    }
    return data;
  });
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

export function getOrganization(signal?: AbortSignal) {
  return request<OrganizationData>('/api/organization', { signal }, async (response) => {
    const data = await readResponse<unknown>(response);
    if (!isOrganizationData(data)) {
      throw new Error('Invalid organization response.');
    }
    return data;
  });
}

export function createFolder(name: string) {
  return write<Folder>('/api/folders', 'POST', { name }, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(response, 201, isFolder, { allowConflict: true }),
  });
}

export function updateFolder(id: number, name: string) {
  return write<Folder>(`/api/folders/${encodeURIComponent(id)}`, 'PUT', { name }, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(
      response,
      200,
      (value): value is Folder => isFolder(value) && value.id === id,
      { allowConflict: true, allowNotFound: true },
    ),
  });
}

export function deleteFolder(id: number) {
  return write<void>(`/api/folders/${encodeURIComponent(id)}`, 'DELETE', undefined, {
    redirect: 'error',
    decode: readOrganizationDeleteReceipt,
  });
}

export function createDeck(name: string, folderId: number | null) {
  return write<Deck>('/api/decks', 'POST', { name, folderId }, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(response, 201, isDeck, {
      allowConflict: true,
      allowNotFound: true,
    }),
  });
}

export function updateDeck(id: number, name: string, folderId: number | null) {
  return write<Deck>(`/api/decks/${encodeURIComponent(id)}`, 'PUT', { name, folderId }, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(
      response,
      200,
      (value): value is Deck => isDeck(value) && value.id === id,
      { allowConflict: true, allowNotFound: true },
    ),
  });
}

export function deleteDeck(id: number) {
  return write<void>(`/api/decks/${encodeURIComponent(id)}`, 'DELETE', undefined, {
    redirect: 'error',
    decode: readOrganizationDeleteReceipt,
  });
}

export function createCategory(name: string) {
  return write<Category>('/api/categories', 'POST', { name }, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(response, 201, isCategory, { allowConflict: true }),
  });
}

export function updateCategory(id: number, name: string) {
  return write<Category>(`/api/categories/${encodeURIComponent(id)}`, 'PUT', { name }, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(
      response,
      200,
      (value): value is Category => isCategory(value) && value.id === id,
      { allowConflict: true, allowNotFound: true },
    ),
  });
}

export function deleteCategory(id: number) {
  return write<void>(`/api/categories/${encodeURIComponent(id)}`, 'DELETE', undefined, {
    redirect: 'error',
    decode: readOrganizationDeleteReceipt,
  });
}

export function updateFlashcardOrganization(
  flashcardId: number,
  payload: { deckId: number | null; categoryIds: number[] },
) {
  return write<FlashcardAssignment>(`/api/flashcards/${encodeURIComponent(flashcardId)}/organization`, 'PUT', payload, {
    redirect: 'error',
    decode: (response) => readOrganizationReceipt(
      response,
      200,
      (value): value is FlashcardAssignment => isAssignment(value) && value.flashcardId === flashcardId,
      { allowNotFound: true },
    ),
  });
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
