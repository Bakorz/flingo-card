package com.flingocard.controller;

import com.flingocard.dto.CategoryRequest;
import com.flingocard.dto.CategoryResponse;
import com.flingocard.dto.DeckRequest;
import com.flingocard.dto.DeckResponse;
import com.flingocard.dto.FlashcardAssignmentResponse;
import com.flingocard.dto.FlashcardOrganizationRequest;
import com.flingocard.dto.FolderRequest;
import com.flingocard.dto.FolderResponse;
import com.flingocard.dto.OrganizationResponse;
import com.flingocard.service.OrganizationService;
import com.flingocard.service.ResourceNotFoundException;
import java.net.URI;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api")
public class OrganizationController {
    private final OrganizationService service;

    public OrganizationController(OrganizationService service) {
        this.service = service;
    }

    @GetMapping("/organization")
    public OrganizationResponse read() {
        return service.read();
    }

    @PostMapping("/folders")
    public ResponseEntity<FolderResponse> createFolder(@RequestBody FolderRequest request) {
        FolderResponse created = service.createFolder(request);
        return ResponseEntity.created(URI.create("/api/folders/" + created.id())).body(created);
    }

    @PutMapping("/folders/{id:[0-9]+}")
    public FolderResponse updateFolder(@PathVariable String id, @RequestBody FolderRequest request) {
        return service.updateFolder(parsePositiveId(id), request);
    }

    @DeleteMapping("/folders/{id:[0-9]+}")
    public ResponseEntity<Void> deleteFolder(@PathVariable String id) {
        service.deleteFolder(parsePositiveId(id));
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/decks")
    public ResponseEntity<DeckResponse> createDeck(@RequestBody DeckRequest request) {
        DeckResponse created = service.createDeck(request);
        return ResponseEntity.created(URI.create("/api/decks/" + created.id())).body(created);
    }

    @PutMapping("/decks/{id:[0-9]+}")
    public DeckResponse updateDeck(@PathVariable String id, @RequestBody DeckRequest request) {
        return service.updateDeck(parsePositiveId(id), request);
    }

    @DeleteMapping("/decks/{id:[0-9]+}")
    public ResponseEntity<Void> deleteDeck(@PathVariable String id) {
        service.deleteDeck(parsePositiveId(id));
        return ResponseEntity.noContent().build();
    }

    @PostMapping("/categories")
    public ResponseEntity<CategoryResponse> createCategory(@RequestBody CategoryRequest request) {
        CategoryResponse created = service.createCategory(request);
        return ResponseEntity.created(URI.create("/api/categories/" + created.id())).body(created);
    }

    @PutMapping("/categories/{id:[0-9]+}")
    public CategoryResponse updateCategory(@PathVariable String id, @RequestBody CategoryRequest request) {
        return service.updateCategory(parsePositiveId(id), request);
    }

    @DeleteMapping("/categories/{id:[0-9]+}")
    public ResponseEntity<Void> deleteCategory(@PathVariable String id) {
        service.deleteCategory(parsePositiveId(id));
        return ResponseEntity.noContent().build();
    }

    @PutMapping("/flashcards/{id:[0-9]+}/organization")
    public FlashcardAssignmentResponse replaceFlashcardOrganization(
            @PathVariable String id, @RequestBody FlashcardOrganizationRequest request) {
        return service.replaceFlashcardOrganization(parsePositiveId(id), request);
    }

    private static long parsePositiveId(String id) {
        try {
            long parsed = Long.parseLong(id);
            if (parsed <= 0) {
                throw new ResourceNotFoundException();
            }
            return parsed;
        } catch (NumberFormatException failure) {
            throw new ResourceNotFoundException();
        }
    }
}
