package com.flingocard.dto;

public record DraftFlashcard(
        String term,
        String pronunciation,
        String meaning,
        String exampleSentence,
        String exampleSentencePinyin,
        String sentenceTranslation,
        String notes) {

    public static DraftFlashcard from(FlashcardRequest card) {
        return new DraftFlashcard(
                card.term(),
                card.pronunciation(),
                card.meaning(),
                card.exampleSentence(),
                card.exampleSentencePinyin(),
                card.sentenceTranslation(),
                card.notes());
    }
}
