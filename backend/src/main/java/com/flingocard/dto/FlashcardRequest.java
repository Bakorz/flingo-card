package com.flingocard.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record FlashcardRequest(
        @NotBlank(message = "Enter the Hanzi for this word.")
        @Size(max = 255, message = "Use at most {max} characters for Hanzi.")
        String term,
        @NotBlank(message = "Enter the Pinyin for this word.")
        @Size(max = 255, message = "Use at most {max} characters for Pinyin.")
        String pronunciation,
        @NotBlank(message = "Enter the English meaning for this word.")
        @Size(max = 255, message = "Use at most {max} characters for the English meaning.")
        String meaning,
        @Size(max = 1000, message = "Use at most {max} characters for the example sentence.")
        String exampleSentence,
        @Size(max = 2000, message = "Use at most {max} characters for the example sentence Pinyin.")
        String exampleSentencePinyin,
        @Size(max = 1000, message = "Use at most {max} characters for the translation.")
        String sentenceTranslation,
        @Size(max = 2000, message = "Use at most {max} characters for notes.")
        String notes) {

    public FlashcardRequest {
        term = trim(term);
        pronunciation = trim(pronunciation);
        meaning = trim(meaning);
        exampleSentence = trim(exampleSentence);
        exampleSentencePinyin = trim(exampleSentencePinyin);
        sentenceTranslation = trim(sentenceTranslation);
        notes = trim(notes);
    }

    private static String trim(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }
}
