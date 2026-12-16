package com.flingocard.controller;

import com.flingocard.dto.BatchCreateFlashcardsRequest;
import com.flingocard.dto.BatchCreateFlashcardsResponse;
import com.flingocard.dto.FlashcardList;
import com.flingocard.dto.FlashcardRequest;
import com.flingocard.dto.FlashcardResponse;
import com.flingocard.service.FlashcardNotFoundException;
import com.flingocard.service.FlashcardService;
import jakarta.validation.Valid;
import java.net.URI;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/flashcards")
public class FlashcardController {
    private final FlashcardService service;

    public FlashcardController(FlashcardService service) {
        this.service = service;
    }

    @GetMapping
    public FlashcardList list(@RequestParam(name = "q", required = false) String query) {
        return service.list(query);
    }

    @GetMapping("/{id:[0-9]+}")
    public FlashcardResponse detail(@PathVariable String id) {
        return service.detail(parseId(id));
    }

    @PutMapping("/{id:[0-9]+}")
    public FlashcardResponse replace(@PathVariable String id, @Valid @RequestBody FlashcardRequest request) {
        return service.replace(parseId(id), request);
    }

    @DeleteMapping("/{id:[0-9]+}")
    public ResponseEntity<Void> delete(@PathVariable String id) {
        service.delete(parseId(id));
        return ResponseEntity.noContent().build();
    }

    @PostMapping
    public ResponseEntity<FlashcardResponse> create(@Valid @RequestBody FlashcardRequest request) {
        FlashcardResponse card = service.create(request);
        return ResponseEntity.created(URI.create("/api/flashcards/" + card.id())).body(card);
    }

    @PostMapping("/batch")
    public ResponseEntity<BatchCreateFlashcardsResponse> createBatch(
            @Valid @RequestBody BatchCreateFlashcardsRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED)
                .body(new BatchCreateFlashcardsResponse(service.createBatch(request.items())));
    }

    private static long parseId(String id) {
        try {
            return Long.parseLong(id);
        } catch (NumberFormatException failure) {
            throw new FlashcardNotFoundException();
        }
    }
}
