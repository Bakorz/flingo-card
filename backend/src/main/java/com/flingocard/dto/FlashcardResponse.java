package com.flingocard.dto;

import com.flingocard.model.Flashcard;
import java.time.Instant;

public record FlashcardResponse(Long id, String term, String pronunciation, String meaning,
                                String exampleSentence, String exampleSentencePinyin,
                                String sentenceTranslation, String notes,
                                String languageCode, Instant createdAt, Instant updatedAt) {
    public static FlashcardResponse from(Flashcard card) {
        return new FlashcardResponse(card.getId(), card.getTerm(), card.getPronunciation(), card.getMeaning(),
                card.getExampleSentence(), card.getExampleSentencePinyin(), card.getSentenceTranslation(), card.getNotes(),
                card.getLanguageCode(), card.getCreatedAt(), card.getUpdatedAt());
    }
}
