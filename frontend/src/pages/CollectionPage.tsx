import { useEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { PageHeading } from '../components/PageHeading';
import {
  FlashcardItem,
  type CardOrganizePanel,
  type DeleteConfirmation,
} from '../components/FlashcardItem';
import {
  ApiError,
  UnconfirmedWriteError,
  cardNotFound,
  deleteFlashcard,
  getAiStatus,
  getOrganization,
  listFlashcards,
  updateFlashcardOrganization,
} from '../services/api';
import type { FlashcardList } from '../types/flashcard';
import type { OrganizationData } from '../types/organization';
import {
  buildOrganizationIndex,
  filterCardsByScope,
  formatDeckQualifiedName,
  formatGroupDisplayName,
  isCardInScope,
  parseScopeParam,
  resolveScope,
  scopeCardCount,
  unfiledCount,
} from '../utils/organization';

type CollectionState =
  | { kind: 'loading'; epoch: number }
  | { kind: 'failed'; query: string; epoch: number }
  | { kind: 'loaded'; query: string; data: FlashcardList; epoch: number };

type OrganizationState =
  | { kind: 'loading'; epoch: number }
  | { kind: 'failed'; epoch: number }
  | { kind: 'loaded'; data: OrganizationData; epoch: number };

type PendingPostSave = {
  id: number;
  scopeRaw: string;
  scopeLabel: string;
  failureFocused?: boolean;
};

type ActivePanel =
  | ({ kind: 'delete' } & DeleteConfirmation)
  | ({ kind: 'organize' } & CardOrganizePanel);

const notices = {
  added: 'Flashcard added.',
  updated: 'Changes saved.',
  deleted: 'Flashcard deleted.',
  organized: 'Organization updated.',
};

function initialNotice(state: unknown): string {
  if (!state || typeof state !== 'object') return '';
  const record = state as { flashcardNotice?: unknown; addedCount?: unknown };
  if (record.flashcardNotice === 'added') return notices.added;
  if (record.flashcardNotice === 'updated') return notices.updated;
  if (
    record.flashcardNotice === 'batchAdded'
    && typeof record.addedCount === 'number'
    && Number.isInteger(record.addedCount)
    && record.addedCount > 0
  ) {
    return record.addedCount === 1 ? '1 flashcard added.' : `${record.addedCount} flashcards added.`;
  }
  return '';
}

function queryOnlyUrl(query: string): string {
  if (!query) return '/flashcards';
  const next = new URLSearchParams();
  next.set('q', query);
  return `/flashcards?${next}`;
}

export function CollectionPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const query = params.get('q')?.trim() ?? '';
  const parsedScope = useMemo(() => parseScopeParam(params), [params]);
  const urlScopeKey = parsedScope.status === 'valid' ? parsedScope.raw : '';

  const [draft, setDraft] = useState({
    query,
    scopeKey: urlScopeKey,
    queryValue: query,
    scopeValue: urlScopeKey,
  });
  const searchInput = useRef<HTMLInputElement>(null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const saved = location.state?.flashcardNotice as unknown;
  const [notice, setNotice] = useState(() => initialNotice(location.state));
  const [listAttempt, setListAttempt] = useState(0);
  const [orgAttempt, setOrgAttempt] = useState(0);
  const [headingKey, setHeadingKey] = useState(0);
  const [syncEpoch, setSyncEpoch] = useState(0);
  const syncEpochRef = useRef(0);
  const [postSaveRefresh, setPostSaveRefresh] = useState(false);
  const [rosterRecoveryExhausted, setRosterRecoveryExhausted] = useState(false);
  const [postSaveTarget, setPostSaveTarget] = useState<{ id: number; scopeRaw: string; scopeLabel: string } | null>(null);
  const [lastKnownOrg, setLastKnownOrg] = useState<OrganizationData>();
  const [collection, setCollection] = useState<CollectionState>({ kind: 'loading', epoch: 0 });
  const [orgState, setOrgState] = useState<OrganizationState>({ kind: 'loading', epoch: 0 });
  const [aiEnabled, setAiEnabled] = useState(false);
  const [activePanel, setActivePanel] = useState<ActivePanel>();
  const writeInFlight = useRef(false);
  const deleteReloadRequired = useRef(new Map<number, string>());
  const organizeButtonRefs = useRef(new Map<number, HTMLButtonElement>());
  const listRequestIdRef = useRef(0);
  const orgRequestIdRef = useRef(0);
  const pendingPostSave = useRef<PendingPostSave | null>(null);
  const repairedRosterMismatch = useRef(false);
  const prevRouteKey = useRef(`${query}\0${urlScopeKey}`);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    if (saved) void navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [saved, navigate, location.pathname, location.search]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++listRequestIdRef.current;
    const requestEpoch = syncEpochRef.current;
    listFlashcards(controller.signal, query).then(
      (data) => {
        if (controller.signal.aborted || !mounted.current || requestId !== listRequestIdRef.current || requestEpoch < syncEpochRef.current) {
          return;
        }
        deleteReloadRequired.current.clear();
        setCollection({ kind: 'loaded', query, data, epoch: requestEpoch });
      },
      () => {
        if (controller.signal.aborted || !mounted.current || requestId !== listRequestIdRef.current || requestEpoch < syncEpochRef.current) {
          return;
        }
        setCollection({ kind: 'failed', query, epoch: requestEpoch });
      },
    );
    return () => controller.abort();
  }, [listAttempt, query]);

  useEffect(() => {
    const controller = new AbortController();
    const requestId = ++orgRequestIdRef.current;
    const requestEpoch = syncEpochRef.current;
    getOrganization(controller.signal).then(
      (data) => {
        if (controller.signal.aborted || !mounted.current || requestId !== orgRequestIdRef.current || requestEpoch < syncEpochRef.current) {
          return;
        }
        setLastKnownOrg(data);
        setOrgState({ kind: 'loaded', data, epoch: requestEpoch });
      },
      () => {
        if (controller.signal.aborted || !mounted.current || requestId !== orgRequestIdRef.current || requestEpoch < syncEpochRef.current) {
          return;
        }
        setOrgState({ kind: 'failed', epoch: requestEpoch });
      },
    );
    return () => controller.abort();
  }, [orgAttempt]);

  useEffect(() => {
    const controller = new AbortController();
    getAiStatus(controller.signal).then(
      (status) => { if (!controller.signal.aborted) setAiEnabled(status.enabled === true); },
      () => { if (!controller.signal.aborted) setAiEnabled(false); },
    );
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const nextRouteKey = `${query}\0${urlScopeKey}`;
    if (prevRouteKey.current !== nextRouteKey) {
      prevRouteKey.current = nextRouteKey;
      pendingPostSave.current = null;
      setPostSaveTarget(null);
      setPostSaveRefresh(false);
    }
  }, [query, urlScopeKey]);

  // Sync draft controls on deep links and Back/Forward navigation without remounting inputs.
  if (draft.query !== query || draft.scopeKey !== urlScopeKey) {
    setDraft({
      query,
      scopeKey: urlScopeKey,
      queryValue: query,
      scopeValue: urlScopeKey,
    });
    if (activePanel?.phase !== 'pending') setActivePanel(undefined);
  }

  const results = collection.kind !== 'loading' && collection.epoch >= syncEpoch && collection.query === query
    ? collection
    : ({ kind: 'loading', epoch: syncEpoch } as const);
  const effectiveOrg = orgState.kind !== 'loading' && orgState.epoch >= syncEpoch
    ? orgState
    : ({ kind: 'loading', epoch: syncEpoch } as const);

  const rosterMismatch = results.kind === 'loaded' && effectiveOrg.kind === 'loaded'
    && results.data.cardSetVersion !== effectiveOrg.data.cardSetVersion;

  const orgIndex = useMemo(
    () => (effectiveOrg.kind === 'loaded' && !rosterMismatch ? buildOrganizationIndex(effectiveOrg.data) : undefined),
    [effectiveOrg, rosterMismatch],
  );

  const resolvedScope = useMemo(
    () => (parsedScope.status === 'valid' && orgIndex ? resolveScope(parsedScope.scope, orgIndex) : undefined),
    [parsedScope, orgIndex],
  );

  const list = results.kind === 'loaded' ? results.data : undefined;
  const countsReady = results.kind === 'loaded' && effectiveOrg.kind === 'loaded' && !rosterMismatch;
  const waitingForOrg = (effectiveOrg.kind === 'loading' || (rosterMismatch && !rosterRecoveryExhausted))
    && (parsedScope.status === 'valid' || postSaveRefresh);
  const effectiveOrgData = effectiveOrg.kind === 'loaded' && !rosterMismatch ? effectiveOrg.data : undefined;
  const selectorOrg = effectiveOrgData ?? (postSaveRefresh && waitingForOrg ? lastKnownOrg : undefined);
  const selectorOrgIndex = useMemo(
    () => (selectorOrg === effectiveOrgData ? orgIndex : selectorOrg ? buildOrganizationIndex(selectorOrg) : undefined),
    [selectorOrg, effectiveOrgData, orgIndex],
  );

  const activeValidScope = parsedScope.status === 'valid' && orgIndex && resolvedScope?.exists
    ? { scope: parsedScope.scope, raw: parsedScope.raw, label: resolvedScope.label }
    : undefined;

  const groupCount = countsReady && list && activeValidScope && orgIndex
    ? scopeCardCount(activeValidScope.scope, list.total, orgIndex)
    : undefined;

  const visibleCards = useMemo(() => {
    if (!list || waitingForOrg) return undefined;
    if (parsedScope.status !== 'valid') return list.items;
    if (!countsReady || !activeValidScope || !orgIndex) return undefined;
    return filterCardsByScope(list.items, activeValidScope.scope, orgIndex);
  }, [list, waitingForOrg, parsedScope.status, countsReady, activeValidScope, orgIndex]);

  // Strict state precedence so invalid/deleted scopes and scoped org failures are never masked by empty states.
  type ViewState =
    | 'invalid-scope'
    | 'scoped-org-failed'
    | 'scoped-roster-mismatch'
    | 'cards-failed'
    | 'loading'
    | 'missing-scope'
    | 'empty-collection'
    | 'empty-group'
    | 'no-matches'
    | 'cards';

  let viewState: ViewState = 'loading';
  if (parsedScope.status === 'invalid') {
    viewState = 'invalid-scope';
  } else if (parsedScope.status === 'valid' && effectiveOrg.kind === 'failed') {
    viewState = 'scoped-org-failed';
  } else if (results.kind === 'failed') {
    viewState = 'cards-failed';
  } else if (results.kind === 'loading' || waitingForOrg) {
    viewState = 'loading';
  } else if (parsedScope.status === 'valid' && rosterMismatch) {
    viewState = 'scoped-roster-mismatch';
  } else if (parsedScope.status === 'valid' && resolvedScope && !resolvedScope.exists) {
    viewState = 'missing-scope';
  } else if (parsedScope.status === 'none' && list && list.total === 0) {
    viewState = 'empty-collection';
  } else if (activeValidScope && groupCount === 0) {
    viewState = 'empty-group';
  } else if (visibleCards && visibleCards.length === 0) {
    viewState = 'no-matches';
  } else if (visibleCards) {
    viewState = 'cards';
  }

  useEffect(() => {
    if (!rosterMismatch) {
      if (countsReady) {
        repairedRosterMismatch.current = false;
        setRosterRecoveryExhausted(false);
      }
      return;
    }
    if (repairedRosterMismatch.current) {
      setRosterRecoveryExhausted(true);
      return;
    }
    repairedRosterMismatch.current = true;
    // A second client changed the card roster between the two GETs. Re-pair once, never replay the PUT.
    refreshReadPair();
  }, [rosterMismatch, countsReady]);

  useEffect(() => {
    const pending = pendingPostSave.current;
    if (!pending || activePanel || results.kind === 'loading' || effectiveOrg.kind === 'loading'
      || (rosterMismatch && !rosterRecoveryExhausted)) {
      return;
    }
    if (results.kind === 'loaded' && effectiveOrg.kind === 'loaded' && orgIndex) {
      pendingPostSave.current = null;
      setPostSaveTarget(null);
      setPostSaveRefresh(false);

      const stayedInScope = parsedScope.status !== 'valid'
        || parsedScope.raw !== pending.scopeRaw
        || isCardInScope(pending.id, parsedScope.scope, orgIndex);

      if (!stayedInScope && pending.scopeLabel) {
        setNotice(`${notices.organized} Moved out of ${pending.scopeLabel}.`);
      }

      if (viewState === 'cards' && visibleCards?.some((card) => card.id === pending.id)) {
        organizeButtonRefs.current.get(pending.id)?.focus();
      } else {
        headingRef.current?.focus();
      }
      return;
    }

    if (!pending.failureFocused) {
      pending.failureFocused = true;
      headingRef.current?.focus();
    }
  }, [activePanel, results, effectiveOrg, orgIndex, parsedScope, viewState, visibleCards]);

  function submitFilter(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (writeInFlight.current) return;
    const nextQuery = draft.queryValue.trim();
    const nextScope = draft.scopeValue;
    pendingPostSave.current = null;
    setPostSaveTarget(null);
    setPostSaveRefresh(false);
    setDraft({ query, scopeKey: urlScopeKey, queryValue: nextQuery, scopeValue: nextScope });
    setActivePanel(undefined);
    setNotice('');
    if (!nextQuery && !nextScope && !location.search) return;
    const nextParams = new URLSearchParams();
    if (nextScope) nextParams.set('scope', nextScope);
    if (nextQuery) nextParams.set('q', nextQuery);
    if (nextParams.toString() !== params.toString() || (!nextQuery && !nextScope && location.search)) {
      setParams(nextParams);
    }
  }

  function clearSearch(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (writeInFlight.current) {
      event.preventDefault();
      return;
    }
    pendingPostSave.current = null;
    setPostSaveTarget(null);
    setPostSaveRefresh(false);
    setActivePanel(undefined);
    setNotice('');
    searchInput.current?.focus();
  }

  function clearScope(event: MouseEvent<HTMLAnchorElement>) {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    if (writeInFlight.current) {
      event.preventDefault();
      return;
    }
    pendingPostSave.current = null;
    setPostSaveTarget(null);
    setPostSaveRefresh(false);
    setActivePanel(undefined);
    setNotice('');
  }

  function refreshReadPair() {
    const nextEpoch = ++syncEpochRef.current;
    setSyncEpoch(nextEpoch);
    setCollection({ kind: 'loading', epoch: nextEpoch });
    setOrgState({ kind: 'loading', epoch: nextEpoch });
    setListAttempt((current) => current + 1);
    setOrgAttempt((current) => current + 1);
  }

  function retryReadPair() {
    repairedRosterMismatch.current = false;
    setRosterRecoveryExhausted(false);
    setActivePanel(undefined);
    refreshReadPair();
  }

  function reloadCollection() {
    setPostSaveRefresh(false);
    setPostSaveTarget(null);
    pendingPostSave.current = null;
    retryReadPair();
    setHeadingKey((current) => current + 1);
  }

  function reloadFailedCards() {
    if (postSaveRefresh || parsedScope.status === 'valid') {
      retryReadPair();
    } else {
      setActivePanel(undefined);
      setCollection({ kind: 'loading', epoch: syncEpochRef.current });
      setListAttempt((current) => current + 1);
    }
    setHeadingKey((current) => current + 1);
  }

  function reloadFailedOrg() {
    if (postSaveRefresh || parsedScope.status === 'valid') {
      retryReadPair();
    } else {
      setActivePanel(undefined);
      setOrgState({ kind: 'loading', epoch: syncEpochRef.current });
      setOrgAttempt((current) => current + 1);
    }
    headingRef.current?.focus();
  }

  function retryRosterMismatch() {
    retryReadPair();
    headingRef.current?.focus();
  }

  function openDeleteConfirmation(id: number) {
    if (writeInFlight.current || (activePanel?.kind === 'delete' && activePanel.id === id)) return;
    const message = deleteReloadRequired.current.get(id);
    setActivePanel(message ? { kind: 'delete', id, phase: 'reload', message } : { kind: 'delete', id, phase: 'ready' });
    setNotice('');
  }

  function openOrganizePanel(id: number) {
    if (writeInFlight.current || !orgIndex || (activePanel?.kind === 'organize' && activePanel.id === id)) return;
    const currentAssignment = orgIndex.assignmentsByCardId.get(id);
    const validDeckId = currentAssignment?.deckId !== undefined && currentAssignment.deckId !== null
      && orgIndex.decksById.has(currentAssignment.deckId)
      ? currentAssignment.deckId
      : null;
    const validCategories = (currentAssignment?.categoryIds ?? []).filter((cid) => orgIndex.categoriesById.has(cid));
    setActivePanel({
      kind: 'organize',
      id,
      deckId: validDeckId,
      categoryIds: validCategories,
      phase: 'ready',
    });
    setNotice('');
  }

  async function confirmDeletion(id: number) {
    if (writeInFlight.current || activePanel?.kind !== 'delete' || activePanel.id !== id
      || deleteReloadRequired.current.has(id)) {
      return;
    }
    writeInFlight.current = true;
    setActivePanel({ kind: 'delete', id, phase: 'pending' });
    try {
      await deleteFlashcard(id);
      if (!mounted.current) return;
      setNotice(notices.deleted);
      reloadCollection();
      void navigate('/flashcards', { replace: true });
    } catch (error) {
      if (!mounted.current) return;
      const message = error instanceof ApiError && error.status === 404 ? cardNotFound
        : error instanceof UnconfirmedWriteError ? "We couldn't confirm the deletion. Reload your collection before trying again."
          : undefined;
      if (message) {
        deleteReloadRequired.current.set(id, message);
        setActivePanel({ kind: 'delete', id, phase: 'reload', message });
      } else {
        setActivePanel({ kind: 'delete', id, phase: 'ready', message: "We couldn't delete this card. Try again." });
      }
    } finally {
      writeInFlight.current = false;
    }
  }

  async function saveOrganize(id: number) {
    if (writeInFlight.current || activePanel?.kind !== 'organize' || activePanel.id !== id
      || activePanel.phase === 'reload') {
      return;
    }
    const { deckId, categoryIds } = activePanel;
    const scopeRaw = urlScopeKey;
    const scopeLabel = activeValidScope?.label ?? '';
    writeInFlight.current = true;
    setActivePanel({ ...activePanel, phase: 'pending', message: undefined });
    try {
      await updateFlashcardOrganization(id, { deckId, categoryIds });
      if (!mounted.current) return;

      setPostSaveRefresh(true);
      const target = { id, scopeRaw, scopeLabel };
      pendingPostSave.current = target;
      setPostSaveTarget(target);
      setNotice(notices.organized);
      retryReadPair();
    } catch (error) {
      if (!mounted.current) return;
      const isMissing = error instanceof ApiError && error.status === 404;
      const isUnconfirmed = error instanceof UnconfirmedWriteError;
      if (isMissing || isUnconfirmed) {
        setActivePanel((current) => (current?.kind === 'organize' && current.id === id ? {
          ...current,
          phase: 'reload',
          message: isMissing
            ? 'This card or one of the selected groups is no longer in your collection. Refresh your collection before trying again.'
            : "We couldn't confirm saving this organization. Refresh your collection before trying again.",
        } : current));
      } else {
        setActivePanel((current) => (current?.kind === 'organize' && current.id === id ? {
          ...current,
          phase: 'ready',
          message: "We couldn't save the organization. Try again.",
        } : current));
      }
    } finally {
      writeInFlight.current = false;
    }
  }

  const panelPending = activePanel?.phase === 'pending';

  let count = '';
  if (list && !waitingForOrg && parsedScope.status === 'none') {
    count = `${query ? `${list.items.length} of ` : ''}${list.total} ${list.total === 1 ? 'card' : 'cards'}`;
  } else if (countsReady && list && activeValidScope && groupCount !== undefined && visibleCards) {
    const noun = groupCount === 1 ? 'card' : 'cards';
    count = query
      ? `${visibleCards.length} of ${groupCount} ${noun} in ${activeValidScope.label} · ${list.total} total`
      : `${groupCount} ${noun} in ${activeValidScope.label} · ${list.total} total`;
  }

  const scopeOnlyTarget = parsedScope.status === 'valid' ? `/flashcards?scope=${parsedScope.raw}` : '/flashcards';
  const allCardsTarget = queryOnlyUrl(query);

  const hasKnownCards = collection.kind === 'loaded' && collection.epoch >= syncEpoch && collection.data.total > 0;
  const showFilterForm = (query || urlScopeKey || hasKnownCards || (postSaveRefresh && (effectiveOrg.kind === 'loaded' || Boolean(lastKnownOrg))))
    && viewState !== 'empty-collection'
    && (Boolean(query) || Boolean(urlScopeKey) || viewState !== 'cards-failed');
  const showScopedStudy = Boolean(countsReady && activeValidScope && groupCount !== undefined && groupCount > 0 && list && list.total > 0);
  const hideHeaderCreateActions = parsedScope.status === 'none' && list?.total === 0;
  const movedOutOfScope = Boolean(
    postSaveTarget
    && countsReady
    && orgIndex
    && parsedScope.status === 'valid'
    && parsedScope.raw === postSaveTarget.scopeRaw
    && postSaveTarget.scopeLabel
    && !isCardInScope(postSaveTarget.id, parsedScope.scope, orgIndex),
  );
  const displayedNotice = movedOutOfScope && postSaveTarget
    ? `${notices.organized} Moved out of ${postSaveTarget.scopeLabel}.`
    : notice;

  return (
    <section className="app-shell page">
      <div className="collection-heading">
        <div>
          <PageHeading key={headingKey} headingRef={headingRef} title="My flashcards" />
          <p className="collection-count" role="status">{count}</p>
        </div>
        <div className="collection-actions">
          {showScopedStudy && activeValidScope && (
            <Link
              className="btn btn-outline-primary action"
              to={`/study?scope=${activeValidScope.raw}`}
              state={{ returnTo: `${location.pathname}${location.search}` }}
            >{`Study ${activeValidScope.label} (${groupCount})`}</Link>
          )}
          {list && list.total > 0 && (
            <Link className="btn btn-outline-primary action" to="/study">
              {list.total === 1 ? 'Study 1 card' : `Study all ${list.total}`}
            </Link>
          )}
          <Link className="btn btn-outline-primary action" to="/organize">Manage groups</Link>
          {!hideHeaderCreateActions && aiEnabled && (
            <Link className="btn btn-outline-primary action" to="/flashcards/generate">Generate drafts</Link>
          )}
          {!hideHeaderCreateActions && (
            <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
          )}
        </div>
      </div>

      {showScopedStudy && query && activeValidScope && (
        <p className="study-scope-note">
          {`Study ${activeValidScope.label} (${groupCount}) studies all cards in ${activeValidScope.label}, not just search matches.`}
        </p>
      )}

      <div role="status" className={displayedNotice ? 'notice notice-success' : 'visually-hidden'}>{displayedNotice}</div>

      {parsedScope.status === 'none' && effectiveOrg.kind === 'failed' && results.kind === 'loaded' && (
        <div role="alert" className="notice notice-error">
          <p className="save-problem-message">
            {postSaveRefresh
              ? "Organization saved. We couldn't refresh your groups."
              : "We couldn't load groups for organizing cards."}
          </p>
          <button type="button" className="btn btn-outline-primary action" onClick={reloadFailedOrg}>
            Retry groups
          </button>
        </div>
      )}

      {(viewState === 'scoped-roster-mismatch' || (parsedScope.status === 'none' && rosterMismatch && rosterRecoveryExhausted)) && (
        <div className="quiet-panel">
          <p role="alert">Your collection changed while loading. Refresh to see current groups and counts.</p>
          <button type="button" className="btn btn-outline-primary action" onClick={retryRosterMismatch}>Try again</button>
        </div>
      )}

      {showFilterForm && (
        <search>
          <form action="/flashcards" method="get" onSubmit={submitFilter} className="field collection-search">
            <div className="collection-filter-controls">
              {selectorOrg && selectorOrgIndex && (
                <div className="field collection-scope-field">
                  <label htmlFor="collection-scope" className="form-label">Group</label>
                  <select
                    id="collection-scope"
                    name="scope"
                    className="form-select"
                    value={draft.scopeValue}
                    onChange={(event) => setDraft((current) => ({ ...current, scopeValue: event.target.value }))}
                  >
                    <option value="">All cards</option>
                    <option value="unfiled">
                      {countsReady && list
                        ? `Unfiled (${unfiledCount(list.total, selectorOrgIndex)})`
                        : 'Unfiled'}
                    </option>
                    {selectorOrg.folders.length > 0 && (
                      <optgroup label="Folders">
                        {selectorOrg.folders.map((folder) => {
                          const label = formatGroupDisplayName('folder', folder);
                          return (
                            <option key={folder.id} value={`folder:${folder.id}`}>
                              {countsReady
                                ? `${label} (${selectorOrgIndex.folderCardCounts.get(folder.id) ?? 0})`
                                : label}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    {selectorOrg.decks.length > 0 && (
                      <optgroup label="Decks">
                        {selectorOrg.decks.map((deck) => {
                          const label = formatDeckQualifiedName(deck, selectorOrgIndex.foldersById);
                          return (
                            <option key={deck.id} value={`deck:${deck.id}`}>
                              {countsReady
                                ? `${label} (${selectorOrgIndex.deckCardCounts.get(deck.id) ?? 0})`
                                : label}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                    {selectorOrg.categories.length > 0 && (
                      <optgroup label="Categories">
                        {selectorOrg.categories.map((category) => {
                          const label = formatGroupDisplayName('category', category);
                          return (
                            <option key={category.id} value={`category:${category.id}`}>
                              {countsReady
                                ? `${label} (${selectorOrgIndex.categoryCardCounts.get(category.id) ?? 0})`
                                : label}
                            </option>
                          );
                        })}
                      </optgroup>
                    )}
                  </select>
                </div>
              )}
              <div className="field collection-search-field">
                <label htmlFor="collection-query" className="form-label">Search Hanzi, Pinyin, or English</label>
                <div className="collection-search-controls">
                  <input ref={searchInput} id="collection-query" className="form-control" type="search" name="q"
                    autoComplete="off" autoCorrect="off" autoCapitalize="none" spellCheck={false} enterKeyHint="search"
                    value={draft.queryValue} onChange={(event) => setDraft((current) => ({ ...current, queryValue: event.target.value }))} />
                  <button type="submit" className="btn btn-outline-primary action" aria-disabled={panelPending}>Search</button>
                </div>
              </div>
            </div>
            {(query || parsedScope.status === 'valid') && viewState !== 'no-matches' && viewState !== 'empty-group' && (
              <div className="collection-filter-actions">
                {query && (
                  <Link className="action" to={scopeOnlyTarget} onClick={clearSearch} aria-disabled={panelPending}>
                    Clear search
                  </Link>
                )}
                {parsedScope.status === 'valid' && (
                  <Link className="action" to={allCardsTarget} onClick={clearScope} aria-disabled={panelPending}>
                    All cards
                  </Link>
                )}
              </div>
            )}
          </form>
        </search>
      )}

      {viewState === 'invalid-scope' && (
        <div className="quiet-panel">
          <p role="alert">That group filter isn't valid.</p>
          <Link className="btn btn-outline-primary action" to={allCardsTarget} onClick={clearScope}>
            All cards
          </Link>
        </div>
      )}

      {viewState === 'scoped-org-failed' && (
        <div className="quiet-panel">
          <p role="alert">
            {postSaveRefresh
              ? "Organization saved. We couldn't refresh your groups for this view."
              : "We couldn't load groups for this view."}
          </p>
          <div className="collection-actions">
            <button type="button" className="btn btn-outline-primary action" onClick={reloadFailedOrg}>
              Try again
            </button>
            <Link className="btn btn-outline-primary action" to={allCardsTarget} onClick={clearScope}>
              All cards
            </Link>
          </div>
        </div>
      )}

      {viewState === 'cards-failed' && (
        <div className="quiet-panel">
          <p role="alert">
            {postSaveRefresh
              ? "Organization saved. We couldn't refresh your cards."
              : "We couldn't load your flashcards."}
          </p>
          <button type="button" className="btn btn-outline-primary action" onClick={reloadFailedCards}>Try again</button>
        </div>
      )}

      {viewState === 'loading' && <p className="quiet-panel">Loading flashcards…</p>}

      {viewState === 'missing-scope' && (
        <div className="quiet-panel">
          <p role="alert">That group is no longer in your collection.</p>
          <Link className="btn btn-outline-primary action" to={allCardsTarget} onClick={clearScope}>
            All cards
          </Link>
        </div>
      )}

      {viewState === 'empty-collection' && (
        <div className="quiet-panel">
          <h2>No flashcards yet</h2>
          <p>Add a word you want to remember.</p>
          <div className="collection-actions">
            <Link className="btn btn-primary action" to="/flashcards/new">New flashcard</Link>
            {aiEnabled && <Link className="btn btn-outline-primary action" to="/flashcards/generate">Generate drafts</Link>}
          </div>
        </div>
      )}

      {viewState === 'empty-group' && activeValidScope && (
        <div className="quiet-panel search-empty">
          <h2 className="group-name">{`No cards in ${activeValidScope.label}`}</h2>
          <div className="collection-actions">
            <Link className="action" to={allCardsTarget} onClick={clearScope} aria-disabled={panelPending}>
              All cards
            </Link>
            {query && (
              <Link className="action" to={scopeOnlyTarget} onClick={clearSearch} aria-disabled={panelPending}>
                Clear search
              </Link>
            )}
          </div>
        </div>
      )}

      {viewState === 'no-matches' && (
        <div className="quiet-panel search-empty">
          <h2 className="group-name">
            {activeValidScope && query
              ? `No matches for “${query}” in ${activeValidScope.label}.`
              : query
                ? `No matches for “${query}”.`
                : 'No matches'}
          </h2>
          <div className="collection-actions">
            {query && (
              <Link to={scopeOnlyTarget} className="action" onClick={clearSearch} aria-disabled={panelPending}>
                Clear search
              </Link>
            )}
            {activeValidScope && (
              <Link to={allCardsTarget} className="action" onClick={clearScope} aria-disabled={panelPending}>
                All cards
              </Link>
            )}
          </div>
        </div>
      )}

      {viewState === 'cards' && visibleCards && (
        <ol className="collection-grid" role="list">
          {visibleCards.map((card) => {
            const assignment = orgIndex?.assignmentsByCardId.get(card.id);
            const savedDeck = assignment?.deckId != null ? orgIndex?.decksById.get(assignment.deckId) : undefined;
            const savedDeckLabel = savedDeck && orgIndex
              ? formatDeckQualifiedName(savedDeck, orgIndex.foldersById)
              : undefined;
            const savedCategoryNames = (assignment?.categoryIds ?? [])
              .map((categoryId) => {
                const category = orgIndex?.categoriesById.get(categoryId);
                return category ? formatGroupDisplayName('category', category) : undefined;
              })
              .filter((name): name is string => Boolean(name));

            return (
              <FlashcardItem
                key={card.id}
                card={card}
                confirmation={activePanel?.kind === 'delete' && activePanel.id === card.id ? activePanel : undefined}
                organize={activePanel?.kind === 'organize' && activePanel.id === card.id ? activePanel : undefined}
                panelPending={panelPending}
                organizationLoaded={Boolean(effectiveOrgData)}
                savedDeckLabel={savedDeckLabel}
                savedCategoryNames={savedCategoryNames}
                decks={effectiveOrgData?.decks ?? []}
                foldersById={orgIndex?.foldersById ?? new Map()}
                categories={effectiveOrgData?.categories ?? []}
                organizeButtonRef={(el) => {
                  if (el) organizeButtonRefs.current.set(card.id, el);
                  else organizeButtonRefs.current.delete(card.id);
                }}
                onRequestDelete={() => openDeleteConfirmation(card.id)}
                onCancelDelete={() => setActivePanel(undefined)}
                onConfirmDelete={() => void confirmDeletion(card.id)}
                onRequestOrganize={() => openOrganizePanel(card.id)}
                onChangeOrganizeDeck={(deckId) => setActivePanel((current) => (
                  current?.kind === 'organize' && current.id === card.id ? { ...current, deckId } : current
                ))}
                onToggleOrganizeCategory={(categoryId) => setActivePanel((current) => {
                  if (current?.kind !== 'organize' || current.id !== card.id) return current;
                  const exists = current.categoryIds.includes(categoryId);
                  const categoryIds = exists
                    ? current.categoryIds.filter((c) => c !== categoryId)
                    : [...current.categoryIds, categoryId];
                  return { ...current, categoryIds };
                })}
                onCancelOrganize={() => setActivePanel(undefined)}
                onSaveOrganize={() => void saveOrganize(card.id)}
                onReload={reloadCollection}
              />
            );
          })}
        </ol>
      )}
    </section>
  );
}
