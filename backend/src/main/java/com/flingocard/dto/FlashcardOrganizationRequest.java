package com.flingocard.dto;

import java.util.List;

public record FlashcardOrganizationRequest(Long deckId, List<Long> categoryIds) {}
