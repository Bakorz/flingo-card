package com.flingocard.dto;

import java.util.List;

public record OrganizationResponse(
        List<FolderResponse> folders,
        List<DeckResponse> decks,
        List<CategoryResponse> categories,
        List<FlashcardAssignmentResponse> assignments,
        String cardSetVersion) {}
