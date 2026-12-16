import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { PageHeading } from '../components/PageHeading';
import {
  ApiError,
  UnconfirmedWriteError,
  createCategory,
  createDeck,
  createFolder,
  deleteCategory,
  deleteDeck,
  deleteFolder,
  getOrganization,
  updateCategory,
  updateDeck,
  updateFolder,
} from '../services/api';
import type { OrganizationData } from '../types/organization';
import {
  type GroupKind,
  buildOrganizationIndex,
  formatGroupDisplayName,
  isBlankGroupName,
} from '../utils/organization';

type CreateFormState = {
  name: string;
  folderId: string;
  pending: boolean;
  fieldErrors: Record<string, string | undefined>;
  alert: string;
  needsReload: boolean;
};

type ItemPanelState =
  | {
      kind: 'edit';
      groupType: GroupKind;
      id: number;
      name: string;
      folderId: string;
      phase: 'ready' | 'pending' | 'reload';
      fieldErrors: Record<string, string | undefined>;
      alert: string;
    }
  | {
      kind: 'delete';
      groupType: GroupKind;
      id: number;
      phase: 'ready' | 'pending' | 'reload';
      alert: string;
    };

function initialCreateState(): CreateFormState {
  return { name: '', folderId: '', pending: false, fieldErrors: {}, alert: '', needsReload: false };
}

function panelKey(groupType: GroupKind, id: number): string {
  return `${groupType}:${id}`;
}

function deleteConsequenceText(groupType: GroupKind, deckCount: number, cardCount: number): string {
  if (groupType === 'folder') {
    if (deckCount === 0) return 'This folder has no decks. No cards will be deleted.';
    return `Its ${deckCount} ${deckCount === 1 ? 'deck' : 'decks'} will move to the top level. No cards will be deleted.`;
  }
  if (groupType === 'deck') {
    if (cardCount === 0) return 'This deck has no cards. No cards will be deleted.';
    return `Its ${cardCount} ${cardCount === 1 ? 'card' : 'cards'} will move to Unfiled. Categories will stay intact.`;
  }
  if (cardCount === 0) {
    return 'This category is not assigned to any cards. No cards or deck assignments will be deleted.';
  }
  return `It will be removed from ${cardCount} ${cardCount === 1 ? 'card' : 'cards'}. No cards or deck assignments will be deleted.`;
}

function deleteButtonLabel(groupType: GroupKind): string {
  if (groupType === 'folder') return 'Delete folder';
  if (groupType === 'deck') return 'Delete deck';
  return 'Delete category';
}

export function OrganizePage() {
  const baseId = useId();
  const [orgData, setOrgData] = useState<OrganizationData>();
  const [loadFailed, setLoadFailed] = useState(false);
  const [reloadFailed, setReloadFailed] = useState(false);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState('');

  const [folderCreate, setFolderCreate] = useState<CreateFormState>(initialCreateState);
  const [deckCreate, setDeckCreate] = useState<CreateFormState>(initialCreateState);
  const [categoryCreate, setCategoryCreate] = useState<CreateFormState>(initialCreateState);
  const [activePanel, setActivePanel] = useState<ItemPanelState>();

  const mounted = useRef(false);
  const writeInFlight = useRef(false);
  const readAbort = useRef<AbortController | null>(null);

  const foldersHeadingRef = useRef<HTMLHeadingElement>(null);
  const decksHeadingRef = useRef<HTMLHeadingElement>(null);
  const categoriesHeadingRef = useRef<HTMLHeadingElement>(null);

  const folderCreateNameRef = useRef<HTMLInputElement>(null);
  const deckCreateNameRef = useRef<HTMLInputElement>(null);
  const deckCreateFolderRef = useRef<HTMLSelectElement>(null);
  const categoryCreateNameRef = useRef<HTMLInputElement>(null);

  const editButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const deleteButtonRefs = useRef(new Map<string, HTMLButtonElement>());
  const editNameRef = useRef<HTMLInputElement>(null);
  const editFolderRef = useRef<HTMLSelectElement>(null);
  const deleteCancelRef = useRef<HTMLButtonElement>(null);
  const deleteReloadRef = useRef<HTMLButtonElement>(null);

  const pendingFocus = useRef<
    | { kind: 'heading'; groupType: GroupKind }
    | { kind: 'editTrigger'; key: string }
    | { kind: 'deleteTrigger'; key: string }
    | { kind: 'createField'; groupType: GroupKind; field: 'name' | 'folderId' }
    | { kind: 'editField'; field: 'name' | 'folderId' }
    | null
  >(null);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      readAbort.current?.abort();
    };
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    readAbort.current = controller;
    getOrganization(controller.signal).then(
      (data) => {
        if (controller.signal.aborted || !mounted.current) return;
        setOrgData(data);
        setLoading(false);
        setLoadFailed(false);
        setReloadFailed(false);
      },
      () => {
        if (controller.signal.aborted || !mounted.current) return;
        setLoading(false);
        if (!orgData) {
          setLoadFailed(true);
        } else {
          setReloadFailed(true);
        }
      },
    );
    return () => controller.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  useEffect(() => {
    const target = pendingFocus.current;
    if (!target) return;
    pendingFocus.current = null;
    if (target.kind === 'heading') {
      if (target.groupType === 'folder') foldersHeadingRef.current?.focus();
      else if (target.groupType === 'deck') decksHeadingRef.current?.focus();
      else categoriesHeadingRef.current?.focus();
    } else if (target.kind === 'editTrigger') {
      editButtonRefs.current.get(target.key)?.focus();
    } else if (target.kind === 'deleteTrigger') {
      deleteButtonRefs.current.get(target.key)?.focus();
    } else if (target.kind === 'createField') {
      if (target.groupType === 'folder') folderCreateNameRef.current?.focus();
      else if (target.groupType === 'deck') {
        if (target.field === 'folderId') deckCreateFolderRef.current?.focus();
        else deckCreateNameRef.current?.focus();
      } else {
        categoryCreateNameRef.current?.focus();
      }
    } else if (target.kind === 'editField') {
      if (target.field === 'folderId') editFolderRef.current?.focus();
      else editNameRef.current?.focus();
    }
  }, [orgData, folderCreate.fieldErrors, deckCreate.fieldErrors, categoryCreate.fieldErrors, activePanel]);

  useEffect(() => {
    if (!activePanel) return;
    if (activePanel.kind === 'delete') {
      if (activePanel.phase === 'reload') {
        deleteReloadRef.current?.focus();
      } else if (activePanel.phase === 'ready') {
        deleteCancelRef.current?.focus();
      }
    } else if (activePanel.kind === 'edit' && activePanel.phase === 'ready' && !activePanel.alert
      && Object.keys(activePanel.fieldErrors).length === 0) {
      editNameRef.current?.focus();
    }
    // Only focus when switching which item/kind/reload phase is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activePanel?.kind, activePanel?.groupType, activePanel?.id, activePanel?.phase]);

  useEffect(() => {
    if (!activePanel || activePanel.phase === 'pending') return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return;
      if (writeInFlight.current || !activePanel) return;
      event.preventDefault();
      const key = panelKey(activePanel.groupType, activePanel.id);
      if (activePanel.kind === 'delete') {
        deleteButtonRefs.current.get(key)?.focus();
      } else {
        editButtonRefs.current.get(key)?.focus();
      }
      setActivePanel(undefined);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [activePanel]);

  const index = useMemo(() => (orgData ? buildOrganizationIndex(orgData) : undefined), [orgData]);

  function isBusy() {
    return writeInFlight.current
      || folderCreate.pending
      || deckCreate.pending
      || categoryCreate.pending
      || activePanel?.phase === 'pending';
  }

  function reloadGroups(options?: { clearPanels?: boolean }) {
    if (writeInFlight.current) return;
    if (options?.clearPanels) {
      setActivePanel(undefined);
      setFolderCreate((c) => ({ ...c, alert: '', fieldErrors: {}, needsReload: false }));
      setDeckCreate((c) => ({ ...c, alert: '', fieldErrors: {}, needsReload: false }));
      setCategoryCreate((c) => ({ ...c, alert: '', fieldErrors: {}, needsReload: false }));
    }
    setReloadFailed(false);
    if (!orgData) {
      setLoading(true);
      setLoadFailed(false);
    }
    setAttempt((n) => n + 1);
  }

  function refreshAfterMutation(): Promise<boolean> {
    readAbort.current?.abort();
    const controller = new AbortController();
    readAbort.current = controller;
    return getOrganization(controller.signal).then(
      (fresh) => {
        if (controller.signal.aborted || !mounted.current) return false;
        setOrgData(fresh);
        setLoadFailed(false);
        setReloadFailed(false);
        return true;
      },
      () => {
        if (controller.signal.aborted || !mounted.current) return false;
        setReloadFailed(true);
        return false;
      },
    );
  }

  function setCreateState(
    groupType: GroupKind,
    updater: (current: CreateFormState) => CreateFormState,
  ) {
    if (groupType === 'folder') setFolderCreate(updater);
    else if (groupType === 'deck') setDeckCreate(updater);
    else setCategoryCreate(updater);
  }

  async function submitCreate(groupType: GroupKind, event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isBusy()) return;
    const state = groupType === 'folder' ? folderCreate : groupType === 'deck' ? deckCreate : categoryCreate;

    writeInFlight.current = true;
    setNotice('');
    setReloadFailed(false);
    setCreateState(groupType, (c) => ({ ...c, pending: true, fieldErrors: {}, alert: '', needsReload: false }));

    try {
      let createdName = '';
      if (groupType === 'folder') {
        const created = await createFolder(state.name);
        createdName = created.name;
      } else if (groupType === 'deck') {
        const folderId = state.folderId ? Number(state.folderId) : null;
        const created = await createDeck(state.name, folderId);
        createdName = created.name;
      } else {
        const created = await createCategory(state.name);
        createdName = created.name;
      }
      if (!mounted.current) return;
      setCreateState(groupType, () => initialCreateState());
      const label = groupType === 'folder' ? 'Folder' : groupType === 'deck' ? 'Deck' : 'Category';
      setNotice(`${label} “${createdName}” created.`);
      await refreshAfterMutation();
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && (error.code === 'VALIDATION_ERROR' || error.code === 'NAME_CONFLICT')) {
        const field = error.fieldErrors.name ? 'name' : error.fieldErrors.folderId ? 'folderId' : 'name';
        pendingFocus.current = { kind: 'createField', groupType, field };
        setCreateState(groupType, (c) => ({
          ...c,
          pending: false,
          fieldErrors: error.fieldErrors,
          alert: Object.keys(error.fieldErrors).length === 0 ? error.message : '',
          needsReload: false,
        }));
      } else if (error instanceof ApiError && error.code === 'NOT_FOUND') {
        setCreateState(groupType, (c) => ({
          ...c,
          pending: false,
          needsReload: true,
          alert: 'That folder is no longer in your collection. Reload groups before trying again.',
        }));
      } else if (error instanceof UnconfirmedWriteError) {
        setCreateState(groupType, (c) => ({
          ...c,
          pending: false,
          needsReload: true,
          alert: "We couldn't confirm adding this group. Reload your groups before trying again.",
        }));
      } else {
        setCreateState(groupType, (c) => ({
          ...c,
          pending: false,
          alert: "We couldn't save this group. Try again.",
        }));
      }
    } finally {
      writeInFlight.current = false;
    }
  }

  function openEdit(groupType: GroupKind, id: number, name: string, folderId: number | null = null) {
    if (isBusy()) return;
    setNotice('');
    setActivePanel({
      kind: 'edit',
      groupType,
      id,
      name: isBlankGroupName(name) ? '' : name,
      folderId: folderId === null ? '' : String(folderId),
      phase: 'ready',
      fieldErrors: {},
      alert: '',
    });
  }

  function openDelete(groupType: GroupKind, id: number) {
    if (isBusy()) return;
    setNotice('');
    setActivePanel({
      kind: 'delete',
      groupType,
      id,
      phase: 'ready',
      alert: '',
    });
  }

  function cancelPanel() {
    if (!activePanel || activePanel.phase === 'pending' || writeInFlight.current) return;
    const key = panelKey(activePanel.groupType, activePanel.id);
    if (activePanel.kind === 'delete') {
      deleteButtonRefs.current.get(key)?.focus();
    } else {
      editButtonRefs.current.get(key)?.focus();
    }
    setActivePanel(undefined);
  }

  async function submitEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activePanel || activePanel.kind !== 'edit' || isBusy() || activePanel.phase === 'reload') return;
    const { groupType, id, name, folderId } = activePanel;

    writeInFlight.current = true;
    setNotice('');
    setReloadFailed(false);
    setActivePanel((current) => (current?.kind === 'edit' ? { ...current, phase: 'pending', fieldErrors: {}, alert: '' } : current));

    try {
      let savedName = '';
      if (groupType === 'folder') {
        const saved = await updateFolder(id, name);
        savedName = saved.name;
      } else if (groupType === 'deck') {
        const parsedFolderId = folderId ? Number(folderId) : null;
        const saved = await updateDeck(id, name, parsedFolderId);
        savedName = saved.name;
      } else {
        const saved = await updateCategory(id, name);
        savedName = saved.name;
      }
      if (!mounted.current) return;
      const key = panelKey(groupType, id);
      const label = groupType === 'folder' ? 'Folder' : groupType === 'deck' ? 'Deck' : 'Category';
      pendingFocus.current = { kind: 'editTrigger', key };
      setActivePanel(undefined);
      setNotice(`${label} “${savedName}” updated.`);
      await refreshAfterMutation();
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && (error.code === 'VALIDATION_ERROR' || error.code === 'NAME_CONFLICT')) {
        const field = error.fieldErrors.name ? 'name' : error.fieldErrors.folderId ? 'folderId' : 'name';
        pendingFocus.current = { kind: 'editField', field };
        setActivePanel((current) => (current?.kind === 'edit' ? {
          ...current,
          phase: 'ready',
          fieldErrors: error.fieldErrors,
          alert: Object.keys(error.fieldErrors).length === 0 ? error.message : '',
        } : current));
      } else if (error instanceof ApiError && error.code === 'NOT_FOUND') {
        setActivePanel((current) => (current?.kind === 'edit' ? {
          ...current,
          phase: 'reload',
          alert: 'This group or folder is no longer in your collection. Reload your groups to see what changed.',
        } : current));
      } else if (error instanceof UnconfirmedWriteError) {
        setActivePanel((current) => (current?.kind === 'edit' ? {
          ...current,
          phase: 'reload',
          alert: "We couldn't confirm saving these changes. Reload your groups before trying again.",
        } : current));
      } else {
        setActivePanel((current) => (current?.kind === 'edit' ? {
          ...current,
          phase: 'ready',
          alert: "We couldn't save your changes. Try again.",
        } : current));
      }
    } finally {
      writeInFlight.current = false;
    }
  }

  async function confirmDelete(groupType: GroupKind, id: number, groupName: string) {
    if (!activePanel || activePanel.kind !== 'delete' || activePanel.id !== id
      || activePanel.groupType !== groupType || activePanel.phase === 'reload' || isBusy()) {
      return;
    }

    writeInFlight.current = true;
    setNotice('');
    setReloadFailed(false);
    setActivePanel({ kind: 'delete', groupType, id, phase: 'pending', alert: '' });

    try {
      if (groupType === 'folder') await deleteFolder(id);
      else if (groupType === 'deck') await deleteDeck(id);
      else await deleteCategory(id);
      if (!mounted.current) return;

      const label = groupType === 'folder' ? 'Folder' : groupType === 'deck' ? 'Deck' : 'Category';
      pendingFocus.current = { kind: 'heading', groupType };
      setActivePanel(undefined);
      setNotice(`${label} “${groupName}” deleted.`);
      await refreshAfterMutation();
    } catch (error) {
      if (!mounted.current) return;
      if (error instanceof ApiError && error.code === 'NOT_FOUND') {
        setActivePanel({
          kind: 'delete',
          groupType,
          id,
          phase: 'reload',
          alert: 'This group is no longer in your collection. Reload your groups to see what changed.',
        });
      } else if (error instanceof UnconfirmedWriteError) {
        setActivePanel({
          kind: 'delete',
          groupType,
          id,
          phase: 'reload',
          alert: "We couldn't confirm deleting this group. Reload your groups before trying again.",
        });
      } else {
        setActivePanel({
          kind: 'delete',
          groupType,
          id,
          phase: 'ready',
          alert: "We couldn't delete this group. Try again.",
        });
      }
    } finally {
      writeInFlight.current = false;
    }
  }

  const busy = isBusy();

  return (
    <section className="app-shell page page-narrow">
      <Link to="/flashcards" className="back-link">Back to my flashcards</Link>
      <PageHeading title="Manage groups" />
      <div role="status" className={notice ? 'notice notice-success' : 'visually-hidden'}>{notice}</div>

      {reloadFailed && (
        <div role="alert" className="notice notice-error">
          <p className="save-problem-message">We couldn't refresh your groups. Check the latest state before trying again.</p>
          <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: false })}>
            Reload groups
          </button>
        </div>
      )}

      {loading && <p className="quiet-panel page-panel">Loading groups…</p>}

      {loadFailed && !orgData && (
        <div className="quiet-panel page-panel">
          <p role="alert">We couldn't load your groups.</p>
          <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups()}>Try again</button>
        </div>
      )}

      {orgData && index && (
        <div className="organize-sections">
          {/* Folders section */}
          <section className="organize-section quiet-panel" aria-labelledby={`${baseId}-folders-heading`}>
            <h2 id={`${baseId}-folders-heading`} ref={foldersHeadingRef} tabIndex={-1}>Folders</h2>
            <form
              className="organize-create-form"
              aria-labelledby={`${baseId}-add-folder-heading`}
              method="post"
              noValidate
              onSubmit={(event) => void submitCreate('folder', event)}
            >
              <h3 id={`${baseId}-add-folder-heading`} className="organize-subheading">Add folder</h3>
              {folderCreate.alert && (
                <div role="alert" className="notice notice-error">
                  <p className="save-problem-message">{folderCreate.alert}</p>
                  {folderCreate.needsReload && (
                    <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                      Reload groups
                    </button>
                  )}
                </div>
              )}
              <div className="field">
                <label htmlFor={`${baseId}-folder-create-name`} className="form-label">Folder name</label>
                <input
                  ref={folderCreateNameRef}
                  id={`${baseId}-folder-create-name`}
                  name="folderName"
                  type="text"
                  className={`form-control${folderCreate.fieldErrors.name ? ' field-invalid' : ''}`}
                  value={folderCreate.name}
                  readOnly={folderCreate.pending}
                  aria-invalid={folderCreate.fieldErrors.name ? 'true' : undefined}
                  aria-describedby={folderCreate.fieldErrors.name ? `${baseId}-folder-create-error` : undefined}
                  onChange={(event) => setFolderCreate((c) => ({
                    ...c,
                    name: event.target.value,
                    fieldErrors: { ...c.fieldErrors, name: undefined },
                  }))}
                />
                {folderCreate.fieldErrors.name && (
                  <p id={`${baseId}-folder-create-error`} className="field-error">{folderCreate.fieldErrors.name}</p>
                )}
              </div>
              <button type="submit" className="btn btn-primary action" disabled={busy}>
                {folderCreate.pending ? 'Saving…' : 'Create folder'}
              </button>
            </form>

            {orgData.folders.length === 0 ? (
              <p className="organize-empty">No folders yet.</p>
            ) : (
              <ul className="organize-list" role="list">
                {orgData.folders.map((folder) => {
                  const key = panelKey('folder', folder.id);
                  const displayName = formatGroupDisplayName('folder', folder);
                  const blankName = isBlankGroupName(folder.name);
                  const deckCount = index.folderDeckCounts.get(folder.id) ?? 0;
                  const cardCount = index.folderCardCounts.get(folder.id) ?? 0;
                  const editing = activePanel?.kind === 'edit' && activePanel.groupType === 'folder' && activePanel.id === folder.id;
                  const deleting = activePanel?.kind === 'delete' && activePanel.groupType === 'folder' && activePanel.id === folder.id;
                  const nameId = `${baseId}-folder-${folder.id}-name`;
                  const renameId = `${baseId}-folder-${folder.id}-rename`;
                  const delId = `${baseId}-folder-${folder.id}-delete`;

                  return (
                    <li key={key} className="organize-row">
                      <div className="organize-row-main">
                        <div className="organize-row-info">
                          <span id={nameId} className="group-name">{displayName}</span>
                          {blankName && (
                            <span className="group-repair-hint">Needs a name. Choose Rename to set one.</span>
                          )}
                          <span className="group-meta">
                            {`${deckCount} ${deckCount === 1 ? 'deck' : 'decks'} · ${cardCount} ${cardCount === 1 ? 'card' : 'cards'}`}
                          </span>
                        </div>
                        <div className="organize-row-actions">
                          <button
                            id={renameId}
                            ref={(el) => {
                              if (el) editButtonRefs.current.set(key, el);
                              else editButtonRefs.current.delete(key);
                            }}
                            type="button"
                            className="card-edit action"
                            disabled={busy && !editing}
                            aria-expanded={editing}
                            aria-labelledby={`${renameId} ${nameId}`}
                            onClick={() => openEdit('folder', folder.id, folder.name)}
                          >Rename</button>
                          <button
                            id={delId}
                            ref={(el) => {
                              if (el) deleteButtonRefs.current.set(key, el);
                              else deleteButtonRefs.current.delete(key);
                            }}
                            type="button"
                            className="card-delete action"
                            disabled={busy && !deleting}
                            aria-expanded={deleting}
                            aria-labelledby={`${delId} ${nameId}`}
                            onClick={() => openDelete('folder', folder.id)}
                          >Delete</button>
                        </div>
                      </div>

                      {editing && activePanel.kind === 'edit' && (
                        <form className="organize-inline-panel" method="post" noValidate onSubmit={(e) => void submitEdit(e)}>
                          {activePanel.alert && (
                            <div role="alert" className="notice notice-error">
                              <p className="save-problem-message">{activePanel.alert}</p>
                            </div>
                          )}
                          <div className="field">
                            <label htmlFor={`${baseId}-edit-folder-${folder.id}-name`} className="form-label">Folder name</label>
                            <input
                              ref={editNameRef}
                              id={`${baseId}-edit-folder-${folder.id}-name`}
                              name="name"
                              type="text"
                              className={`form-control${activePanel.fieldErrors.name ? ' field-invalid' : ''}`}
                              value={activePanel.name}
                              readOnly={activePanel.phase !== 'ready'}
                              aria-invalid={activePanel.fieldErrors.name ? 'true' : undefined}
                              aria-describedby={activePanel.fieldErrors.name ? `${baseId}-edit-folder-${folder.id}-err` : undefined}
                              onChange={(event) => setActivePanel((c) => (c?.kind === 'edit' ? {
                                ...c,
                                name: event.target.value,
                                fieldErrors: { ...c.fieldErrors, name: undefined },
                              } : c))}
                            />
                            {activePanel.fieldErrors.name && (
                              <p id={`${baseId}-edit-folder-${folder.id}-err`} className="field-error">{activePanel.fieldErrors.name}</p>
                            )}
                          </div>
                          <div className="confirmation-actions">
                            <button
                              type="button"
                              className="btn btn-outline-primary action"
                              aria-disabled={activePanel.phase === 'pending' || undefined}
                              onClick={cancelPanel}
                            >Cancel</button>
                            {activePanel.phase === 'reload' ? (
                              <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                                Reload groups
                              </button>
                            ) : (
                              <button type="submit" className="btn btn-primary action" disabled={activePanel.phase === 'pending'}>
                                {activePanel.phase === 'pending' ? 'Saving…' : 'Save folder'}
                              </button>
                            )}
                          </div>
                        </form>
                      )}

                      {deleting && activePanel.kind === 'delete' && (
                        <div className="delete-confirmation" role="group" aria-labelledby={`${baseId}-del-folder-${folder.id}-title`}>
                          <h3 id={`${baseId}-del-folder-${folder.id}-title`}>
                            Delete <span className="group-name">{displayName}</span>?
                          </h3>
                          <p>{deleteConsequenceText('folder', deckCount, cardCount)}</p>
                          {activePanel.alert && <p className="delete-error" role="alert">{activePanel.alert}</p>}
                          <div className="confirmation-actions">
                            <button
                              ref={deleteCancelRef}
                              type="button"
                              className="btn btn-outline-primary action"
                              aria-disabled={activePanel.phase === 'pending' || undefined}
                              onClick={cancelPanel}
                            >Cancel</button>
                            {activePanel.phase === 'reload' ? (
                              <button ref={deleteReloadRef} type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                                Reload groups
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-danger action"
                                aria-disabled={activePanel.phase === 'pending' || undefined}
                                onClick={() => void confirmDelete('folder', folder.id, displayName)}
                              >{activePanel.phase === 'pending' ? 'Deleting…' : deleteButtonLabel('folder')}</button>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Decks section */}
          <section className="organize-section quiet-panel" aria-labelledby={`${baseId}-decks-heading`}>
            <h2 id={`${baseId}-decks-heading`} ref={decksHeadingRef} tabIndex={-1}>Decks</h2>
            <form
              className="organize-create-form"
              aria-labelledby={`${baseId}-add-deck-heading`}
              method="post"
              noValidate
              onSubmit={(event) => void submitCreate('deck', event)}
            >
              <h3 id={`${baseId}-add-deck-heading`} className="organize-subheading">Add deck</h3>
              {deckCreate.alert && (
                <div role="alert" className="notice notice-error">
                  <p className="save-problem-message">{deckCreate.alert}</p>
                  {deckCreate.needsReload && (
                    <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                      Reload groups
                    </button>
                  )}
                </div>
              )}
              <div className="field">
                <label htmlFor={`${baseId}-deck-create-name`} className="form-label">Deck name</label>
                <input
                  ref={deckCreateNameRef}
                  id={`${baseId}-deck-create-name`}
                  name="deckName"
                  type="text"
                  className={`form-control${deckCreate.fieldErrors.name ? ' field-invalid' : ''}`}
                  value={deckCreate.name}
                  readOnly={deckCreate.pending}
                  aria-invalid={deckCreate.fieldErrors.name ? 'true' : undefined}
                  aria-describedby={deckCreate.fieldErrors.name ? `${baseId}-deck-create-error` : undefined}
                  onChange={(event) => setDeckCreate((c) => ({
                    ...c,
                    name: event.target.value,
                    fieldErrors: { ...c.fieldErrors, name: undefined },
                  }))}
                />
                {deckCreate.fieldErrors.name && (
                  <p id={`${baseId}-deck-create-error`} className="field-error">{deckCreate.fieldErrors.name}</p>
                )}
              </div>
              <div className="field">
                <label htmlFor={`${baseId}-deck-create-folder`} className="form-label">Folder</label>
                <select
                  ref={deckCreateFolderRef}
                  id={`${baseId}-deck-create-folder`}
                  name="folderId"
                  className={`form-select${deckCreate.fieldErrors.folderId ? ' field-invalid' : ''}`}
                  value={deckCreate.folderId}
                  disabled={deckCreate.pending}
                  aria-invalid={deckCreate.fieldErrors.folderId ? 'true' : undefined}
                  aria-describedby={deckCreate.fieldErrors.folderId ? `${baseId}-deck-create-folder-error` : undefined}
                  onChange={(event) => setDeckCreate((c) => ({
                    ...c,
                    folderId: event.target.value,
                    fieldErrors: { ...c.fieldErrors, folderId: undefined },
                  }))}
                >
                  <option value="">No folder</option>
                  {orgData.folders.map((folder) => (
                    <option key={folder.id} value={String(folder.id)}>{formatGroupDisplayName('folder', folder)}</option>
                  ))}
                </select>
                {deckCreate.fieldErrors.folderId && (
                  <p id={`${baseId}-deck-create-folder-error`} className="field-error">{deckCreate.fieldErrors.folderId}</p>
                )}
              </div>
              <button type="submit" className="btn btn-primary action" disabled={busy}>
                {deckCreate.pending ? 'Saving…' : 'Create deck'}
              </button>
            </form>

            {orgData.decks.length === 0 ? (
              <p className="organize-empty">No decks yet.</p>
            ) : (
              <ul className="organize-list" role="list">
                {orgData.decks.map((deck) => {
                  const key = panelKey('deck', deck.id);
                  const displayName = formatGroupDisplayName('deck', deck);
                  const blankName = isBlankGroupName(deck.name);
                  const cardCount = index.deckCardCounts.get(deck.id) ?? 0;
                  const parentFolder = deck.folderId !== null ? index.foldersById.get(deck.folderId) : undefined;
                  const parentFolderName = parentFolder ? formatGroupDisplayName('folder', parentFolder) : undefined;
                  const editing = activePanel?.kind === 'edit' && activePanel.groupType === 'deck' && activePanel.id === deck.id;
                  const deleting = activePanel?.kind === 'delete' && activePanel.groupType === 'deck' && activePanel.id === deck.id;
                  const nameId = `${baseId}-deck-${deck.id}-name`;
                  const editId = `${baseId}-deck-${deck.id}-edit`;
                  const delId = `${baseId}-deck-${deck.id}-delete`;

                  return (
                    <li key={key} className="organize-row">
                      <div className="organize-row-main">
                        <div className="organize-row-info">
                          <span id={nameId} className="group-name">{displayName}</span>
                          {blankName && (
                            <span className="group-repair-hint">Needs a name. Choose Edit to set one.</span>
                          )}
                          <span className="group-meta group-name">
                            {`${parentFolderName ? `In ${parentFolderName}` : 'Top level'} · ${cardCount} ${cardCount === 1 ? 'card' : 'cards'}`}
                          </span>
                        </div>
                        <div className="organize-row-actions">
                          <button
                            id={editId}
                            ref={(el) => {
                              if (el) editButtonRefs.current.set(key, el);
                              else editButtonRefs.current.delete(key);
                            }}
                            type="button"
                            className="card-edit action"
                            disabled={busy && !editing}
                            aria-expanded={editing}
                            aria-labelledby={`${editId} ${nameId}`}
                            onClick={() => openEdit('deck', deck.id, deck.name, deck.folderId)}
                          >Edit</button>
                          <button
                            id={delId}
                            ref={(el) => {
                              if (el) deleteButtonRefs.current.set(key, el);
                              else deleteButtonRefs.current.delete(key);
                            }}
                            type="button"
                            className="card-delete action"
                            disabled={busy && !deleting}
                            aria-expanded={deleting}
                            aria-labelledby={`${delId} ${nameId}`}
                            onClick={() => openDelete('deck', deck.id)}
                          >Delete</button>
                        </div>
                      </div>

                      {editing && activePanel.kind === 'edit' && (
                        <form className="organize-inline-panel" method="post" noValidate onSubmit={(e) => void submitEdit(e)}>
                          {activePanel.alert && (
                            <div role="alert" className="notice notice-error">
                              <p className="save-problem-message">{activePanel.alert}</p>
                            </div>
                          )}
                          <div className="field">
                            <label htmlFor={`${baseId}-edit-deck-${deck.id}-name`} className="form-label">Deck name</label>
                            <input
                              ref={editNameRef}
                              id={`${baseId}-edit-deck-${deck.id}-name`}
                              name="name"
                              type="text"
                              className={`form-control${activePanel.fieldErrors.name ? ' field-invalid' : ''}`}
                              value={activePanel.name}
                              readOnly={activePanel.phase !== 'ready'}
                              aria-invalid={activePanel.fieldErrors.name ? 'true' : undefined}
                              aria-describedby={activePanel.fieldErrors.name ? `${baseId}-edit-deck-${deck.id}-err` : undefined}
                              onChange={(event) => setActivePanel((c) => (c?.kind === 'edit' ? {
                                ...c,
                                name: event.target.value,
                                fieldErrors: { ...c.fieldErrors, name: undefined },
                              } : c))}
                            />
                            {activePanel.fieldErrors.name && (
                              <p id={`${baseId}-edit-deck-${deck.id}-err`} className="field-error">{activePanel.fieldErrors.name}</p>
                            )}
                          </div>
                          <div className="field">
                            <label htmlFor={`${baseId}-edit-deck-${deck.id}-folder`} className="form-label">Folder</label>
                            <select
                              ref={editFolderRef}
                              id={`${baseId}-edit-deck-${deck.id}-folder`}
                              name="folderId"
                              className={`form-select${activePanel.fieldErrors.folderId ? ' field-invalid' : ''}`}
                              value={activePanel.folderId}
                              disabled={activePanel.phase !== 'ready'}
                              aria-invalid={activePanel.fieldErrors.folderId ? 'true' : undefined}
                              onChange={(event) => setActivePanel((c) => (c?.kind === 'edit' ? {
                                ...c,
                                folderId: event.target.value,
                                fieldErrors: { ...c.fieldErrors, folderId: undefined },
                              } : c))}
                            >
                              <option value="">No folder</option>
                              {orgData.folders.map((folder) => (
                                <option key={folder.id} value={String(folder.id)}>{formatGroupDisplayName('folder', folder)}</option>
                              ))}
                            </select>
                          </div>
                          <div className="confirmation-actions">
                            <button
                              type="button"
                              className="btn btn-outline-primary action"
                              aria-disabled={activePanel.phase === 'pending' || undefined}
                              onClick={cancelPanel}
                            >Cancel</button>
                            {activePanel.phase === 'reload' ? (
                              <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                                Reload groups
                              </button>
                            ) : (
                              <button type="submit" className="btn btn-primary action" disabled={activePanel.phase === 'pending'}>
                                {activePanel.phase === 'pending' ? 'Saving…' : 'Save deck'}
                              </button>
                            )}
                          </div>
                        </form>
                      )}

                      {deleting && activePanel.kind === 'delete' && (
                        <div className="delete-confirmation" role="group" aria-labelledby={`${baseId}-del-deck-${deck.id}-title`}>
                          <h3 id={`${baseId}-del-deck-${deck.id}-title`}>
                            Delete <span className="group-name">{displayName}</span>?
                          </h3>
                          <p>{deleteConsequenceText('deck', 0, cardCount)}</p>
                          {activePanel.alert && <p className="delete-error" role="alert">{activePanel.alert}</p>}
                          <div className="confirmation-actions">
                            <button
                              ref={deleteCancelRef}
                              type="button"
                              className="btn btn-outline-primary action"
                              aria-disabled={activePanel.phase === 'pending' || undefined}
                              onClick={cancelPanel}
                            >Cancel</button>
                            {activePanel.phase === 'reload' ? (
                              <button ref={deleteReloadRef} type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                                Reload groups
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-danger action"
                                aria-disabled={activePanel.phase === 'pending' || undefined}
                                onClick={() => void confirmDelete('deck', deck.id, displayName)}
                              >{activePanel.phase === 'pending' ? 'Deleting…' : deleteButtonLabel('deck')}</button>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* Categories section */}
          <section className="organize-section quiet-panel" aria-labelledby={`${baseId}-categories-heading`}>
            <h2 id={`${baseId}-categories-heading`} ref={categoriesHeadingRef} tabIndex={-1}>Categories</h2>
            <form
              className="organize-create-form"
              aria-labelledby={`${baseId}-add-cat-heading`}
              method="post"
              noValidate
              onSubmit={(event) => void submitCreate('category', event)}
            >
              <h3 id={`${baseId}-add-cat-heading`} className="organize-subheading">Add category</h3>
              {categoryCreate.alert && (
                <div role="alert" className="notice notice-error">
                  <p className="save-problem-message">{categoryCreate.alert}</p>
                  {categoryCreate.needsReload && (
                    <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                      Reload groups
                    </button>
                  )}
                </div>
              )}
              <div className="field">
                <label htmlFor={`${baseId}-category-create-name`} className="form-label">Category name</label>
                <input
                  ref={categoryCreateNameRef}
                  id={`${baseId}-category-create-name`}
                  name="categoryName"
                  type="text"
                  className={`form-control${categoryCreate.fieldErrors.name ? ' field-invalid' : ''}`}
                  value={categoryCreate.name}
                  readOnly={categoryCreate.pending}
                  aria-invalid={categoryCreate.fieldErrors.name ? 'true' : undefined}
                  aria-describedby={categoryCreate.fieldErrors.name ? `${baseId}-category-create-error` : undefined}
                  onChange={(event) => setCategoryCreate((c) => ({
                    ...c,
                    name: event.target.value,
                    fieldErrors: { ...c.fieldErrors, name: undefined },
                  }))}
                />
                {categoryCreate.fieldErrors.name && (
                  <p id={`${baseId}-category-create-error`} className="field-error">{categoryCreate.fieldErrors.name}</p>
                )}
              </div>
              <button type="submit" className="btn btn-primary action" disabled={busy}>
                {categoryCreate.pending ? 'Saving…' : 'Create category'}
              </button>
            </form>

            {orgData.categories.length === 0 ? (
              <p className="organize-empty">No categories yet.</p>
            ) : (
              <ul className="organize-list" role="list">
                {orgData.categories.map((category) => {
                  const key = panelKey('category', category.id);
                  const displayName = formatGroupDisplayName('category', category);
                  const blankName = isBlankGroupName(category.name);
                  const cardCount = index.categoryCardCounts.get(category.id) ?? 0;
                  const editing = activePanel?.kind === 'edit' && activePanel.groupType === 'category' && activePanel.id === category.id;
                  const deleting = activePanel?.kind === 'delete' && activePanel.groupType === 'category' && activePanel.id === category.id;
                  const nameId = `${baseId}-category-${category.id}-name`;
                  const renameId = `${baseId}-category-${category.id}-rename`;
                  const delId = `${baseId}-category-${category.id}-delete`;

                  return (
                    <li key={key} className="organize-row">
                      <div className="organize-row-main">
                        <div className="organize-row-info">
                          <span id={nameId} className="group-name">{displayName}</span>
                          {blankName && (
                            <span className="group-repair-hint">Needs a name. Choose Rename to set one.</span>
                          )}
                          <span className="group-meta">{`${cardCount} ${cardCount === 1 ? 'card' : 'cards'}`}</span>
                        </div>
                        <div className="organize-row-actions">
                          <button
                            id={renameId}
                            ref={(el) => {
                              if (el) editButtonRefs.current.set(key, el);
                              else editButtonRefs.current.delete(key);
                            }}
                            type="button"
                            className="card-edit action"
                            disabled={busy && !editing}
                            aria-expanded={editing}
                            aria-labelledby={`${renameId} ${nameId}`}
                            onClick={() => openEdit('category', category.id, category.name)}
                          >Rename</button>
                          <button
                            id={delId}
                            ref={(el) => {
                              if (el) deleteButtonRefs.current.set(key, el);
                              else deleteButtonRefs.current.delete(key);
                            }}
                            type="button"
                            className="card-delete action"
                            disabled={busy && !deleting}
                            aria-expanded={deleting}
                            aria-labelledby={`${delId} ${nameId}`}
                            onClick={() => openDelete('category', category.id)}
                          >Delete</button>
                        </div>
                      </div>

                      {editing && activePanel.kind === 'edit' && (
                        <form className="organize-inline-panel" method="post" noValidate onSubmit={(e) => void submitEdit(e)}>
                          {activePanel.alert && (
                            <div role="alert" className="notice notice-error">
                              <p className="save-problem-message">{activePanel.alert}</p>
                            </div>
                          )}
                          <div className="field">
                            <label htmlFor={`${baseId}-edit-cat-${category.id}-name`} className="form-label">Category name</label>
                            <input
                              ref={editNameRef}
                              id={`${baseId}-edit-cat-${category.id}-name`}
                              name="name"
                              type="text"
                              className={`form-control${activePanel.fieldErrors.name ? ' field-invalid' : ''}`}
                              value={activePanel.name}
                              readOnly={activePanel.phase !== 'ready'}
                              aria-invalid={activePanel.fieldErrors.name ? 'true' : undefined}
                              aria-describedby={activePanel.fieldErrors.name ? `${baseId}-edit-cat-${category.id}-err` : undefined}
                              onChange={(event) => setActivePanel((c) => (c?.kind === 'edit' ? {
                                ...c,
                                name: event.target.value,
                                fieldErrors: { ...c.fieldErrors, name: undefined },
                              } : c))}
                            />
                            {activePanel.fieldErrors.name && (
                              <p id={`${baseId}-edit-cat-${category.id}-err`} className="field-error">{activePanel.fieldErrors.name}</p>
                            )}
                          </div>
                          <div className="confirmation-actions">
                            <button
                              type="button"
                              className="btn btn-outline-primary action"
                              aria-disabled={activePanel.phase === 'pending' || undefined}
                              onClick={cancelPanel}
                            >Cancel</button>
                            {activePanel.phase === 'reload' ? (
                              <button type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                                Reload groups
                              </button>
                            ) : (
                              <button type="submit" className="btn btn-primary action" disabled={activePanel.phase === 'pending'}>
                                {activePanel.phase === 'pending' ? 'Saving…' : 'Save category'}
                              </button>
                            )}
                          </div>
                        </form>
                      )}

                      {deleting && activePanel.kind === 'delete' && (
                        <div className="delete-confirmation" role="group" aria-labelledby={`${baseId}-del-cat-${category.id}-title`}>
                          <h3 id={`${baseId}-del-cat-${category.id}-title`}>
                            Delete <span className="group-name">{displayName}</span>?
                          </h3>
                          <p>{deleteConsequenceText('category', 0, cardCount)}</p>
                          {activePanel.alert && <p className="delete-error" role="alert">{activePanel.alert}</p>}
                          <div className="confirmation-actions">
                            <button
                              ref={deleteCancelRef}
                              type="button"
                              className="btn btn-outline-primary action"
                              aria-disabled={activePanel.phase === 'pending' || undefined}
                              onClick={cancelPanel}
                            >Cancel</button>
                            {activePanel.phase === 'reload' ? (
                              <button ref={deleteReloadRef} type="button" className="btn btn-outline-primary action" onClick={() => reloadGroups({ clearPanels: true })}>
                                Reload groups
                              </button>
                            ) : (
                              <button
                                type="button"
                                className="btn btn-danger action"
                                aria-disabled={activePanel.phase === 'pending' || undefined}
                                onClick={() => void confirmDelete('category', category.id, displayName)}
                              >{activePanel.phase === 'pending' ? 'Deleting…' : deleteButtonLabel('category')}</button>
                            )}
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>
      )}
    </section>
  );
}
