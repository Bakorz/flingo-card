package com.flingocard.dto;

import java.util.List;

public record FlashcardList(List<FlashcardResponse> items, int total, String cardSetVersion) {}
