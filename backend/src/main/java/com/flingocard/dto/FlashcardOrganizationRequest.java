package com.flingocard.dto;

import java.util.List;
import tools.jackson.databind.annotation.JsonDeserialize;

@JsonDeserialize(using = FlashcardOrganizationRequestDeserializer.class)
public record FlashcardOrganizationRequest(Long deckId, List<Long> categoryIds) {}
