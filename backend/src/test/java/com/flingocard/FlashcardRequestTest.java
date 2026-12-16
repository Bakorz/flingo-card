package com.flingocard;

import com.flingocard.dto.FlashcardRequest;
import jakarta.validation.Validation;
import org.junit.jupiter.api.Test;

import static org.assertj.core.api.Assertions.assertThat;

class FlashcardRequestTest {
    @Test
    void trimsBeforeSizeValidationAndKeepsTheOriginalWriting() {
        String term = "学".repeat(255);
        String notes = "词".repeat(2000);
        var card = new FlashcardRequest("　" + term + "　", " lǜ ", " green ",
                "\n\t", "　\t ", null, " " + notes + " ");

        assertThat(card.term()).isEqualTo(term);
        assertThat(card.pronunciation()).isEqualTo("lǜ");
        assertThat(card.meaning()).isEqualTo("green");
        assertThat(card.exampleSentence()).isNull();
        assertThat(card.exampleSentencePinyin()).isNull();
        assertThat(card.sentenceTranslation()).isNull();
        assertThat(card.notes()).isEqualTo(notes);
        try (var factory = Validation.buildDefaultValidatorFactory()) {
            assertThat(factory.getValidator().validate(card)).isEmpty();
        }
    }
}
