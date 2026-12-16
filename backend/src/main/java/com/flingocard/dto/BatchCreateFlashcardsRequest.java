package com.flingocard.dto;

import jakarta.validation.Valid;
import jakarta.validation.constraints.NotNull;
import jakarta.validation.constraints.Size;
import java.util.List;

public record BatchCreateFlashcardsRequest(
        @NotNull(message = "Select between 1 and 5 flashcards to save.")
        @Size(min = 1, max = 5, message = "Select between 1 and 5 flashcards to save.")
        List<@NotNull(message = "Each flashcard entry is required.") @Valid FlashcardRequest> items) {}
