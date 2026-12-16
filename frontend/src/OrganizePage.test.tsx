import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from './App';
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
} from './services/api';
import type { OrganizationData } from './types/organization';

vi.mock('./services/api', async (importOriginal) => ({
  ...await importOriginal<typeof import('./services/api')>(),
  getOrganization: vi.fn(),
  createFolder: vi.fn(),
  updateFolder: vi.fn(),
  deleteFolder: vi.fn(),
  createDeck: vi.fn(),
  updateDeck: vi.fn(),
  deleteDeck: vi.fn(),
  createCategory: vi.fn(),
  updateCategory: vi.fn(),
  deleteCategory: vi.fn(),
}));

const sampleOrg: OrganizationData = {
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
    { flashcardId: 1, deckId: 10, categoryIds: [20, 21] },
    { flashcardId: 2, deckId: 11, categoryIds: [20] },
  ],
};

function showOrganize() {
  render(<MemoryRouter initialEntries={['/organize']}><App /></MemoryRouter>);
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(getOrganization).mockResolvedValue({
    folders: [],
    decks: [],
    categories: [],
    assignments: [],
  });
});

describe('Manage groups (/organize)', () => {
  it('renders folders (decks and cards counts), decks, categories, and failed load retry', async () => {
    vi.mocked(getOrganization).mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(sampleOrg);
    const user = showOrganize();
    expect(await screen.findByText("We couldn't load your groups.")).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Try again' }));

    const foldersSection = (await screen.findByRole('heading', { name: 'Folders' })).closest('section')!;
    expect(within(foldersSection).getByText('HSK 1')).toBeInTheDocument();
    expect(within(foldersSection).getByText('2 decks · 2 cards')).toBeInTheDocument();

    const decksSection = screen.getByRole('heading', { name: 'Decks' }).closest('section')!;
    expect(within(decksSection).getByText('Lesson 1')).toBeInTheDocument();
    expect(within(decksSection).getAllByText('In HSK 1 · 1 card')).toHaveLength(2);

    const categoriesSection = screen.getByRole('heading', { name: 'Categories' }).closest('section')!;
    expect(within(categoriesSection).getByText('Drinks')).toBeInTheDocument();
    expect(within(categoriesSection).getByText('2 cards')).toBeInTheDocument();
    expect(within(categoriesSection).getByText('1 card')).toBeInTheDocument();
  });

  it('creates groups, handles inline 400 Unfiled and 409 NAME_CONFLICT with focus, and updates decks across folders', async () => {
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(sampleOrg)
      .mockResolvedValueOnce({
        ...sampleOrg,
        decks: [
          ...sampleOrg.decks,
          { id: 12, name: 'Top Deck', folderId: null },
        ],
      })
      .mockResolvedValueOnce({
        ...sampleOrg,
        decks: [
          { id: 10, name: 'Lesson 1', folderId: null },
          sampleOrg.decks[1]!,
          { id: 12, name: 'Top Deck', folderId: null },
        ],
      });
    vi.mocked(createDeck)
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Check fields', {
        name: 'Unfiled is reserved for cards without a deck.',
      }))
      .mockRejectedValueOnce(new ApiError(409, 'NAME_CONFLICT', 'Conflict', {
        name: 'A deck with this name already exists.',
      }))
      .mockResolvedValueOnce({ id: 12, name: 'Top Deck', folderId: null });
    vi.mocked(updateDeck).mockResolvedValueOnce({ id: 10, name: 'Lesson 1', folderId: null });

    const user = showOrganize();
    const deckInput = await screen.findByLabelText('Deck name');
    const folderSelect = screen.getByLabelText('Folder');
    expect(within(folderSelect).getByRole('option', { name: 'No folder' })).toBeInTheDocument();

    await user.type(deckInput, 'Unfiled');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));
    expect(await screen.findByText('Unfiled is reserved for cards without a deck.')).toBeInTheDocument();
    expect(deckInput).toHaveAttribute('aria-invalid', 'true');
    expect(deckInput).toHaveFocus();

    await user.clear(deckInput);
    await user.type(deckInput, 'lesson 1');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));
    expect(await screen.findByText('A deck with this name already exists.')).toBeInTheDocument();
    expect(deckInput).toHaveAttribute('aria-invalid', 'true');
    expect(deckInput).toHaveFocus();

    await user.clear(deckInput);
    await user.type(deckInput, 'Top Deck');
    await user.click(screen.getByRole('button', { name: 'Create deck' }));
    expect(await screen.findByText('Deck “Top Deck” created.')).toBeInTheDocument();
    expect(deckInput).toHaveValue('');

    // Move Lesson 1 to No folder (top level)
    await user.click(screen.getByRole('button', { name: 'Edit Lesson 1' }));
    const editPanel = screen.getByRole('button', { name: 'Save deck' }).closest('form')!;
    const editFolderSelect = within(editPanel).getByLabelText('Folder');
    await user.selectOptions(editFolderSelect, '');
    await user.click(within(editPanel).getByRole('button', { name: 'Save deck' }));
    expect(updateDeck).toHaveBeenCalledWith(10, 'Lesson 1', null);
    expect(await screen.findByText('Deck “Lesson 1” updated.')).toBeInTheDocument();
  });

  it('requires explicit confirmation before deleting, focuses Cancel/heading properly, and offers read-only reload on unconfirmed writes', async () => {
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(sampleOrg)
      .mockResolvedValueOnce({
        ...sampleOrg,
        folders: [],
        decks: sampleOrg.decks.map((d) => ({ ...d, folderId: null })),
      })
      .mockResolvedValueOnce(sampleOrg);
    vi.mocked(deleteFolder).mockResolvedValueOnce(undefined);
    vi.mocked(createFolder).mockRejectedValueOnce(new UnconfirmedWriteError());

    const user = showOrganize();
    const deleteHsk1Btn = await screen.findByRole('button', { name: 'Delete HSK 1' });
    await user.click(deleteHsk1Btn);

    const dialogGroup = screen.getByRole('group', { name: 'Delete HSK 1?' });
    expect(within(dialogGroup).getByText('Its 2 decks will move to the top level. No cards will be deleted.')).toBeInTheDocument();
    expect(within(dialogGroup).getByRole('button', { name: 'Cancel' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(deleteHsk1Btn).toHaveFocus();
    expect(deleteFolder).not.toHaveBeenCalled();

    await user.click(deleteHsk1Btn);
    await user.click(screen.getByRole('button', { name: 'Delete folder' }));
    expect(deleteFolder).toHaveBeenCalledExactlyOnceWith(1);
    expect(await screen.findByText('Folder “HSK 1” deleted.')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Folders' })).toHaveFocus();

    // Unconfirmed write keeps input visible and offers Reload groups without replaying POST.
    const folderInput = screen.getByLabelText('Folder name');
    await user.type(folderInput, 'New Folder');
    await user.click(screen.getByRole('button', { name: 'Create folder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't confirm adding this group.");
    expect(folderInput).toHaveValue('New Folder');
    await user.click(screen.getByRole('button', { name: 'Reload groups' }));
    expect(createFolder).toHaveBeenCalledTimes(1);
    expect(getOrganization).toHaveBeenCalledTimes(3);
  });

  it('shows non-destructive copy on deck & category delete without deleting cards, and keeps unused mocks referenced cleanly', async () => {
    vi.mocked(getOrganization).mockResolvedValue(sampleOrg);
    vi.mocked(updateFolder).mockResolvedValue({ id: 1, name: 'HSK 1' });
    vi.mocked(createCategory).mockResolvedValue({ id: 22, name: 'Verbs' });
    vi.mocked(updateCategory).mockResolvedValue({ id: 20, name: 'Drinks' });
    vi.mocked(deleteDeck).mockResolvedValue(undefined);
    vi.mocked(deleteCategory).mockResolvedValue(undefined);

    const user = showOrganize();
    await user.click(await screen.findByRole('button', { name: 'Delete Lesson 1' }));
    expect(screen.getByText('Its 1 card will move to Unfiled. Categories will stay intact.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Cancel' }));

    await user.click(screen.getByRole('button', { name: 'Delete Drinks' }));
    expect(screen.getByText('It will be removed from 2 cards. No cards or deck assignments will be deleted.')).toBeInTheDocument();
  });

  it('displays Unnamed labels and repair guidance for Unicode-whitespace groups across rows, selects, and delete flows while keeping healthy groups usable', async () => {
    const unicodeOrg: OrganizationData = {
      folders: [
        { id: 1, name: '\u00A0' },
        { id: 2, name: 'HSK 2' },
      ],
      decks: [
        { id: 10, name: '\u202F', folderId: 1 },
        { id: 11, name: 'Lesson 2', folderId: 2 },
      ],
      categories: [
        { id: 20, name: '\uFEFF' },
        { id: 21, name: 'Verbs' },
      ],
      assignments: [
        { flashcardId: 1, deckId: 10, categoryIds: [20] },
        { flashcardId: 2, deckId: 11, categoryIds: [21] },
      ],
    };
    vi.mocked(getOrganization)
      .mockResolvedValueOnce(unicodeOrg)
      .mockResolvedValueOnce({ ...unicodeOrg, folders: [{ id: 2, name: 'HSK 2' }], decks: unicodeOrg.decks.map((d) => (d.folderId === 1 ? { ...d, folderId: null } : d)) })
      .mockResolvedValueOnce({ ...unicodeOrg, folders: [{ id: 2, name: 'HSK 2' }], decks: [{ id: 11, name: 'Lesson 2', folderId: 2 }] })
      .mockResolvedValueOnce({ ...unicodeOrg, folders: [{ id: 2, name: 'HSK 2' }], decks: [{ id: 11, name: 'Lesson 2', folderId: 2 }], categories: [{ id: 21, name: 'Verbs' }] });
    vi.mocked(deleteFolder).mockResolvedValueOnce(undefined);
    vi.mocked(deleteDeck).mockResolvedValueOnce(undefined);
    vi.mocked(deleteCategory).mockResolvedValueOnce(undefined);

    const user = showOrganize();
    const foldersSection = (await screen.findByRole('heading', { name: 'Folders' })).closest('section')!;
    expect(within(foldersSection).getByText('Unnamed folder #1')).toBeInTheDocument();
    expect(within(foldersSection).getByText('Needs a name. Choose Rename to set one.')).toBeInTheDocument();
    expect(within(foldersSection).getByText('HSK 2')).toBeInTheDocument();

    const decksSection = screen.getByRole('heading', { name: 'Decks' }).closest('section')!;
    expect(within(decksSection).getByText('Unnamed deck #10')).toBeInTheDocument();
    expect(within(decksSection).getByText('Needs a name. Choose Edit to set one.')).toBeInTheDocument();
    expect(within(decksSection).getByText('In Unnamed folder #1 · 1 card')).toBeInTheDocument();
    expect(within(decksSection).getByText('Lesson 2')).toBeInTheDocument();
    expect(within(decksSection).getByText('In HSK 2 · 1 card')).toBeInTheDocument();

    const createFolderSelect = within(decksSection).getByLabelText('Folder');
    expect(within(createFolderSelect).getByRole('option', { name: 'Unnamed folder #1' })).toBeInTheDocument();
    expect(within(createFolderSelect).getByRole('option', { name: 'HSK 2' })).toBeInTheDocument();

    const categoriesSection = screen.getByRole('heading', { name: 'Categories' }).closest('section')!;
    expect(within(categoriesSection).getByText('Unnamed category #20')).toBeInTheDocument();
    expect(within(categoriesSection).getByText('Needs a name. Choose Rename to set one.')).toBeInTheDocument();
    expect(within(categoriesSection).getByText('Verbs')).toBeInTheDocument();

    // Edit panel folder select also formats unnamed parent folder.
    await user.click(screen.getByRole('button', { name: 'Edit Lesson 2' }));
    const editForm = screen.getByRole('button', { name: 'Save deck' }).closest('form')!;
    expect(within(within(editForm).getByLabelText('Folder')).getByRole('option', { name: 'Unnamed folder #1' })).toBeInTheDocument();
    await user.click(within(editForm).getByRole('button', { name: 'Cancel' }));

    // Delete prompts and status notices show Unnamed labels.
    await user.click(screen.getByRole('button', { name: 'Delete Unnamed folder #1' }));
    expect(screen.getByRole('group', { name: 'Delete Unnamed folder #1?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete folder' }));
    expect(deleteFolder).toHaveBeenCalledExactlyOnceWith(1);
    expect(await screen.findByText('Folder “Unnamed folder #1” deleted.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Unnamed deck #10' }));
    expect(screen.getByRole('group', { name: 'Delete Unnamed deck #10?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete deck' }));
    expect(deleteDeck).toHaveBeenCalledExactlyOnceWith(10);
    expect(await screen.findByText('Deck “Unnamed deck #10” deleted.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Delete Unnamed category #20' }));
    expect(screen.getByRole('group', { name: 'Delete Unnamed category #20?' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Delete category' }));
    expect(deleteCategory).toHaveBeenCalledExactlyOnceWith(20);
    expect(await screen.findByText('Category “Unnamed category #20” deleted.')).toBeInTheDocument();
  });

  it('opens empty input on Rename/Edit for unnamed groups, preserves state on Escape/Cancel with zero writes, and persists explicit renames', async () => {
    const unicodeOrg: OrganizationData = {
      folders: [{ id: 1, name: '\u00A0' }],
      decks: [{ id: 10, name: '\u202F', folderId: 1 }],
      categories: [{ id: 20, name: '\uFEFF' }],
      assignments: [{ flashcardId: 1, deckId: 10, categoryIds: [20] }],
    };
    const renamedFolderOrg: OrganizationData = {
      ...unicodeOrg,
      folders: [{ id: 1, name: 'HSK 1' }],
    };
    const renamedDeckOrg: OrganizationData = {
      ...renamedFolderOrg,
      decks: [{ id: 10, name: 'Lesson 1', folderId: 1 }],
    };
    const renamedAllOrg: OrganizationData = {
      ...renamedDeckOrg,
      categories: [{ id: 20, name: 'Drinks' }],
    };

    vi.mocked(getOrganization)
      .mockResolvedValueOnce(unicodeOrg)
      .mockResolvedValueOnce(renamedFolderOrg)
      .mockResolvedValueOnce(renamedDeckOrg)
      .mockResolvedValueOnce(renamedAllOrg);
    vi.mocked(updateFolder).mockResolvedValueOnce({ id: 1, name: 'HSK 1' });
    vi.mocked(updateDeck).mockResolvedValueOnce({ id: 10, name: 'Lesson 1', folderId: 1 });
    vi.mocked(updateCategory).mockResolvedValueOnce({ id: 20, name: 'Drinks' });

    const user = showOrganize();
    const renameFolderBtn = await screen.findByRole('button', { name: 'Rename Unnamed folder #1' });
    await user.click(renameFolderBtn);
    const folderEditForm = screen.getByRole('button', { name: 'Save folder' }).closest('form')!;
    const folderEditInput = within(folderEditForm).getByLabelText('Folder name');
    expect(folderEditInput).toHaveValue('');
    expect(folderEditInput).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(updateFolder).not.toHaveBeenCalled();
    expect(renameFolderBtn).toHaveFocus();
    const foldersSection = screen.getByRole('heading', { name: 'Folders' }).closest('section')!;
    expect(within(foldersSection).getByText('Unnamed folder #1')).toBeInTheDocument();
    expect(screen.getByText('In Unnamed folder #1 · 1 card')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Unnamed deck #10' }));
    const deckEditForm = screen.getByRole('button', { name: 'Save deck' }).closest('form')!;
    expect(within(deckEditForm).getByLabelText('Deck name')).toHaveValue('');
    await user.click(within(deckEditForm).getByRole('button', { name: 'Cancel' }));
    expect(updateDeck).not.toHaveBeenCalled();
    expect(screen.getByText('Unnamed deck #10')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rename Unnamed category #20' }));
    const catEditForm = screen.getByRole('button', { name: 'Save category' }).closest('form')!;
    expect(within(catEditForm).getByLabelText('Category name')).toHaveValue('');
    await user.keyboard('{Escape}');
    expect(updateCategory).not.toHaveBeenCalled();
    expect(screen.getByText('Unnamed category #20')).toBeInTheDocument();

    // Explicit renames call update APIs and propagate across all UI surfaces.
    await user.click(screen.getByRole('button', { name: 'Rename Unnamed folder #1' }));
    const activeFolderForm = screen.getByRole('button', { name: 'Save folder' }).closest('form')!;
    await user.type(within(activeFolderForm).getByLabelText('Folder name'), 'HSK 1');
    await user.click(within(activeFolderForm).getByRole('button', { name: 'Save folder' }));
    expect(updateFolder).toHaveBeenCalledExactlyOnceWith(1, 'HSK 1');
    expect(await screen.findByText('Folder “HSK 1” updated.')).toBeInTheDocument();
    expect(screen.getByText('In HSK 1 · 1 card')).toBeInTheDocument();
    expect(screen.queryByText('Unnamed folder #1')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Edit Unnamed deck #10' }));
    const activeDeckForm = screen.getByRole('button', { name: 'Save deck' }).closest('form')!;
    await user.type(within(activeDeckForm).getByLabelText('Deck name'), 'Lesson 1');
    await user.click(within(activeDeckForm).getByRole('button', { name: 'Save deck' }));
    expect(updateDeck).toHaveBeenCalledExactlyOnceWith(10, 'Lesson 1', 1);
    expect(await screen.findByText('Deck “Lesson 1” updated.')).toBeInTheDocument();
    expect(screen.queryByText('Unnamed deck #10')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rename Unnamed category #20' }));
    const activeCatForm = screen.getByRole('button', { name: 'Save category' }).closest('form')!;
    await user.type(within(activeCatForm).getByLabelText('Category name'), 'Drinks');
    await user.click(within(activeCatForm).getByRole('button', { name: 'Save category' }));
    expect(updateCategory).toHaveBeenCalledExactlyOnceWith(20, 'Drinks');
    expect(await screen.findByText('Category “Drinks” updated.')).toBeInTheDocument();
    expect(screen.queryByText('Unnamed category #20')).not.toBeInTheDocument();
    expect(screen.queryByText(/Needs a name\./)).not.toBeInTheDocument();
  });

  it('handles blank create and rename 400 VALIDATION_ERROR by focusing the name field cleanly without stale alerts, success notices, or reload buttons', async () => {
    vi.mocked(getOrganization).mockResolvedValue(sampleOrg);
    vi.mocked(createFolder)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Server error'))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Check fields', {
        name: 'Enter a folder name.',
      }));
    vi.mocked(updateFolder)
      .mockRejectedValueOnce(new ApiError(500, 'INTERNAL_ERROR', 'Server error'))
      .mockRejectedValueOnce(new ApiError(400, 'VALIDATION_ERROR', 'Check fields', {
        name: 'Enter a folder name.',
      }));

    const user = showOrganize();
    const folderInput = await screen.findByLabelText('Folder name');
    await user.type(folderInput, 'Temp');
    await user.click(screen.getByRole('button', { name: 'Create folder' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't save this group. Try again.");

    await user.clear(folderInput);
    await user.click(screen.getByRole('button', { name: 'Create folder' }));
    expect(await screen.findByText('Enter a folder name.')).toBeInTheDocument();
    expect(folderInput).toHaveAttribute('aria-invalid', 'true');
    expect(folderInput).toHaveFocus();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/created\./)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reload groups' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Rename HSK 1' }));
    const editForm = screen.getByRole('button', { name: 'Save folder' }).closest('form')!;
    const editInput = within(editForm).getByLabelText('Folder name');
    await user.click(within(editForm).getByRole('button', { name: 'Save folder' }));
    expect(await within(editForm).findByRole('alert')).toHaveTextContent("We couldn't save your changes. Try again.");

    await user.clear(editInput);
    await user.click(within(editForm).getByRole('button', { name: 'Save folder' }));
    expect(await within(editForm).findByText('Enter a folder name.')).toBeInTheDocument();
    expect(editInput).toHaveAttribute('aria-invalid', 'true');
    expect(editInput).toHaveFocus();
    expect(within(editForm).queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByText(/updated\./)).not.toBeInTheDocument();
    expect(within(editForm).queryByRole('button', { name: 'Reload groups' })).not.toBeInTheDocument();
  });
});
