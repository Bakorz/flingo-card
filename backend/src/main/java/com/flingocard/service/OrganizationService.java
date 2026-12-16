package com.flingocard.service;

import com.flingocard.dto.CategoryRequest;
import com.flingocard.dto.CategoryResponse;
import com.flingocard.dto.DeckRequest;
import com.flingocard.dto.DeckResponse;
import com.flingocard.dto.FlashcardAssignmentResponse;
import com.flingocard.dto.FlashcardOrganizationRequest;
import com.flingocard.dto.FolderRequest;
import com.flingocard.dto.FolderResponse;
import com.flingocard.dto.OrganizationResponse;
import com.flingocard.model.Category;
import com.flingocard.model.Deck;
import com.flingocard.model.Folder;
import com.flingocard.repository.CategoryRepository;
import com.flingocard.repository.DeckRepository;
import com.flingocard.repository.FolderRepository;
import com.flingocard.service.OrganizationNameNormalizer.NormalizedName;
import java.sql.Types;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeMap;
import java.util.TreeSet;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import static com.flingocard.service.OrganizationNameNormalizer.BOUNDARY_WHITESPACE;

@Service
public class OrganizationService {
    private final FolderRepository folderRepository;
    private final DeckRepository deckRepository;
    private final CategoryRepository categoryRepository;
    private final JdbcTemplate jdbc;
    private final NamedParameterJdbcTemplate namedJdbc;

    public OrganizationService(
            FolderRepository folderRepository,
            DeckRepository deckRepository,
            CategoryRepository categoryRepository,
            JdbcTemplate jdbc,
            NamedParameterJdbcTemplate namedJdbc) {
        this.folderRepository = folderRepository;
        this.deckRepository = deckRepository;
        this.categoryRepository = categoryRepository;
        this.jdbc = jdbc;
        this.namedJdbc = namedJdbc;
    }

    @Transactional(readOnly = true, isolation = org.springframework.transaction.annotation.Isolation.REPEATABLE_READ)
    public OrganizationResponse read() {
        List<FolderResponse> folders = folderRepository.findAllByOrderByComparisonKeyAscIdAsc()
                .stream().map(FolderResponse::from).toList();
        List<DeckResponse> decks = deckRepository.findAllByOrderByComparisonKeyAscIdAsc()
                .stream().map(DeckResponse::from).toList();
        List<CategoryResponse> categories = categoryRepository.findAllByOrderByComparisonKeyAscIdAsc()
                .stream().map(CategoryResponse::from).toList();

        Map<Long, MutableAssignment> byCard = new TreeMap<>();
        var cardIds = java.util.stream.LongStream.builder();
        jdbc.query("SELECT id, deck_id FROM flashcards ORDER BY id ASC", rs -> {
            long flashcardId = rs.getLong("id");
            cardIds.add(flashcardId);
            Long deckId = rs.getObject("deck_id", Long.class);
            if (deckId != null) {
                byCard.put(flashcardId, new MutableAssignment(deckId));
            }
        });
        jdbc.query("SELECT flashcard_id, category_id FROM flashcard_categories ORDER BY flashcard_id ASC, category_id ASC",
                rs -> {
                    long flashcardId = rs.getLong("flashcard_id");
                    long categoryId = rs.getLong("category_id");
                    byCard.computeIfAbsent(flashcardId, ignored -> new MutableAssignment(null))
                            .addCategory(categoryId);
                });

        List<FlashcardAssignmentResponse> assignments = byCard.entrySet().stream()
                .filter(entry -> entry.getValue().isAssigned())
                .map(entry -> new FlashcardAssignmentResponse(
                        entry.getKey(),
                        entry.getValue().deckId,
                        List.copyOf(entry.getValue().categoryIds)))
                .toList();

        return new OrganizationResponse(folders, decks, categories, assignments, CardSetVersion.of(cardIds.build()));
    }

    @Transactional
    public FolderResponse createFolder(FolderRequest request) {
        NormalizedName normalized = validateGroupName(request.name(), "folder", false);
        if (folderRepository.hasNameConflict(normalized.comparisonKey(), BOUNDARY_WHITESPACE, null)) {
            throw new NameConflictException("A folder with this name already exists.");
        }
        return FolderResponse.from(
                folderRepository.saveAndFlush(new Folder(normalized.displayName(), normalized.comparisonKey())));
    }

    @Transactional
    public FolderResponse updateFolder(long id, FolderRequest request) {
        NormalizedName normalized = validateGroupName(request.name(), "folder", false);
        Folder folder = folderRepository.findById(id).orElseThrow(ResourceNotFoundException::new);
        if (folderRepository.hasNameConflict(normalized.comparisonKey(), BOUNDARY_WHITESPACE, id)) {
            throw new NameConflictException("A folder with this name already exists.");
        }
        folder.rename(normalized.displayName(), normalized.comparisonKey());
        return FolderResponse.from(folderRepository.saveAndFlush(folder));
    }

    @Transactional
    public void deleteFolder(long id) {
        Folder folder = folderRepository.findById(id).orElseThrow(ResourceNotFoundException::new);
        folderRepository.delete(folder);
    }

    @Transactional
    public DeckResponse createDeck(DeckRequest request) {
        NormalizedName normalized = validateDeckRequest(request);
        if (request.folderId() != null && !folderRepository.existsById(request.folderId())) {
            throw new ResourceNotFoundException();
        }
        if (deckRepository.hasNameConflict(normalized.comparisonKey(), BOUNDARY_WHITESPACE, null)) {
            throw new NameConflictException("A deck with this name already exists.");
        }
        return DeckResponse.from(deckRepository.saveAndFlush(
                new Deck(normalized.displayName(), normalized.comparisonKey(), request.folderId())));
    }

    @Transactional
    public DeckResponse updateDeck(long id, DeckRequest request) {
        NormalizedName normalized = validateDeckRequest(request);
        Deck deck = deckRepository.findById(id).orElseThrow(ResourceNotFoundException::new);
        if (request.folderId() != null && !folderRepository.existsById(request.folderId())) {
            throw new ResourceNotFoundException();
        }
        if (deckRepository.hasNameConflict(normalized.comparisonKey(), BOUNDARY_WHITESPACE, id)) {
            throw new NameConflictException("A deck with this name already exists.");
        }
        deck.update(normalized.displayName(), normalized.comparisonKey(), request.folderId());
        return DeckResponse.from(deckRepository.saveAndFlush(deck));
    }

    @Transactional
    public void deleteDeck(long id) {
        Deck deck = deckRepository.findById(id).orElseThrow(ResourceNotFoundException::new);
        deckRepository.delete(deck);
    }

    @Transactional
    public CategoryResponse createCategory(CategoryRequest request) {
        NormalizedName normalized = validateGroupName(request.name(), "category", false);
        if (categoryRepository.hasNameConflict(normalized.comparisonKey(), BOUNDARY_WHITESPACE, null)) {
            throw new NameConflictException("A category with this name already exists.");
        }
        return CategoryResponse.from(
                categoryRepository.saveAndFlush(new Category(normalized.displayName(), normalized.comparisonKey())));
    }

    @Transactional
    public CategoryResponse updateCategory(long id, CategoryRequest request) {
        NormalizedName normalized = validateGroupName(request.name(), "category", false);
        Category category = categoryRepository.findById(id).orElseThrow(ResourceNotFoundException::new);
        if (categoryRepository.hasNameConflict(normalized.comparisonKey(), BOUNDARY_WHITESPACE, id)) {
            throw new NameConflictException("A category with this name already exists.");
        }
        category.rename(normalized.displayName(), normalized.comparisonKey());
        return CategoryResponse.from(categoryRepository.saveAndFlush(category));
    }

    @Transactional
    public void deleteCategory(long id) {
        Category category = categoryRepository.findById(id).orElseThrow(ResourceNotFoundException::new);
        categoryRepository.delete(category);
    }

    @Transactional
    public FlashcardAssignmentResponse replaceFlashcardOrganization(
            long flashcardId, FlashcardOrganizationRequest request) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        Long deckId = request.deckId();
        if (deckId != null && deckId <= 0) {
            fieldErrors.put("deckId", "Choose a valid deck.");
        }
        Set<Long> sortedCategories = new TreeSet<>();
        if (request.categoryIds() == null) {
            fieldErrors.put("categoryIds", "Category IDs are required.");
        } else {
            for (Long categoryId : request.categoryIds()) {
                if (categoryId == null || categoryId <= 0) {
                    fieldErrors.putIfAbsent("categoryIds", "Choose valid categories.");
                } else if (!sortedCategories.add(categoryId)) {
                    fieldErrors.putIfAbsent("categoryIds", "Duplicate category IDs are not allowed.");
                }
            }
        }
        if (!fieldErrors.isEmpty()) {
            throw new ValidationException(fieldErrors);
        }

        List<Long> categoryIds = List.copyOf(sortedCategories);

        List<Long> locked = jdbc.queryForList(
                "SELECT id FROM flashcards WHERE id = ? FOR UPDATE", Long.class, flashcardId);
        if (locked.isEmpty()) {
            throw new ResourceNotFoundException();
        }
        if (deckId != null) {
            Boolean deckExists = jdbc.queryForObject(
                    "SELECT EXISTS (SELECT 1 FROM decks WHERE id = ?)", Boolean.class, deckId);
            if (!Boolean.TRUE.equals(deckExists)) {
                throw new ResourceNotFoundException();
            }
        }
        if (!categoryIds.isEmpty()) {
            Long matching = namedJdbc.queryForObject(
                    "SELECT COUNT(*) FROM categories WHERE id IN (:ids)",
                    Map.of("ids", categoryIds),
                    Long.class);
            if (matching == null || matching != categoryIds.size()) {
                throw new ResourceNotFoundException();
            }
        }

        jdbc.update(
                "UPDATE flashcards SET deck_id = ? WHERE id = ?",
                new Object[] {deckId, flashcardId},
                new int[] {Types.BIGINT, Types.BIGINT});
        jdbc.update("DELETE FROM flashcard_categories WHERE flashcard_id = ?", flashcardId);
        for (long categoryId : categoryIds) {
            jdbc.update(
                    "INSERT INTO flashcard_categories (flashcard_id, category_id) VALUES (?, ?)",
                    flashcardId,
                    categoryId);
        }
        return new FlashcardAssignmentResponse(flashcardId, deckId, categoryIds);
    }

    private static NormalizedName validateGroupName(String rawName, String groupLabel, boolean forbidUnfiled) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        NormalizedName normalized = OrganizationNameNormalizer.normalize(rawName, groupLabel, forbidUnfiled, fieldErrors);
        if (!fieldErrors.isEmpty()) {
            throw new ValidationException(fieldErrors);
        }
        return normalized;
    }

    private static NormalizedName validateDeckRequest(DeckRequest request) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        NormalizedName normalized = OrganizationNameNormalizer.normalize(request.name(), "deck", true, fieldErrors);
        if (request.folderId() != null && request.folderId() <= 0) {
            fieldErrors.put("folderId", "Choose a valid folder.");
        }
        if (!fieldErrors.isEmpty()) {
            throw new ValidationException(fieldErrors);
        }
        return normalized;
    }

    private static final class MutableAssignment {
        private final Long deckId;
        private final List<Long> categoryIds = new ArrayList<>();

        private MutableAssignment(Long deckId) {
            this.deckId = deckId;
        }

        private void addCategory(long categoryId) {
            if (!categoryIds.contains(categoryId)) {
                categoryIds.add(categoryId);
            }
        }

        private boolean isAssigned() {
            return deckId != null || !categoryIds.isEmpty();
        }
    }
}
