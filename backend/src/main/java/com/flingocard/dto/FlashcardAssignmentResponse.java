package com.flingocard.dto;

import java.util.List;

public record FlashcardAssignmentResponse(long flashcardId, Long deckId, List<Long> categoryIds) {}
