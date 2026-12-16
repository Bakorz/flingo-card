package com.flingocard.dto;

import com.flingocard.model.Deck;

public record DeckResponse(long id, String name, Long folderId) {
    public static DeckResponse from(Deck deck) {
        return new DeckResponse(deck.getId(), deck.getName(), deck.getFolderId());
    }
}
