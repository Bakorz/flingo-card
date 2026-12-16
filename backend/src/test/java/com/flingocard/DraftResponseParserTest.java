package com.flingocard;

import com.flingocard.dto.DraftFlashcard;
import com.flingocard.service.AiException;
import com.flingocard.service.DraftResponseParser;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

class DraftResponseParserTest {
    private static ValidatorFactory validatorFactory;
    private static DraftResponseParser parser;

    @BeforeAll
    static void setUpParser() {
        validatorFactory = Validation.buildDefaultValidatorFactory();
        parser = new DraftResponseParser(validatorFactory.getValidator());
    }

    @AfterAll
    static void tearDownParser() {
        if (validatorFactory != null) {
            validatorFactory.close();
        }
    }

    @Test
    void parsesSingleDraftPreservingToneMarksAndStrippingSurroundingWhitespace() {
        String raw = """
                {
                  "drafts": [
                    {
                      "term": "\u3000学习  ",
                      "pronunciation": " xuéxí\u3000",
                      "meaning": "  to study  ",
                      "exampleSentence": "  我每天学习中文。 ",
                      "exampleSentencePinyin": "\u3000Wǒ měitiān xuéxí Zhōngwén. ",
                      "sentenceTranslation": " I study Chinese  every day. ",
                      "notes": "  càidān, lǜ, mǐfàn  "
                    }
                  ]
                }""";

        List<DraftFlashcard> drafts = parser.parseAndValidate(raw);

        assertThat(drafts).containsExactly(new DraftFlashcard(
                "学习",
                "xuéxí",
                "to study",
                "我每天学习中文。",
                "Wǒ měitiān xuéxí Zhōngwén.",
                "I study Chinese  every day.",
                "càidān, lǜ, mǐfàn"));
    }

    @Test
    void parsesThreeDraftsWithOmittedExplicitNullAndWhitespaceOnlyOptionals() {
        String raw = """
                {
                  "drafts": [
                    {
                      "term": "菜单",
                      "pronunciation": "càidān",
                      "meaning": "menu",
                      "exampleSentence": "请给我菜单。",
                      "exampleSentencePinyin": "Qǐng gěi wǒ càidān.",
                      "sentenceTranslation": "Please give me the menu.",
                      "notes": "Also check lǜ and xuéxí."
                    },
                    {
                      "term": "茶",
                      "pronunciation": "chá",
                      "meaning": "tea"
                    },
                    {
                      "term": "米饭",
                      "pronunciation": "mǐfàn",
                      "meaning": "cooked rice",
                      "exampleSentence": null,
                      "exampleSentencePinyin": "   ",
                      "sentenceTranslation": "\u3000",
                      "notes": " \\t\\n\u3000 "
                    }
                  ]
                }""";

        List<DraftFlashcard> drafts = parser.parseAndValidate(raw);

        assertThat(drafts).containsExactly(
                new DraftFlashcard(
                        "菜单",
                        "càidān",
                        "menu",
                        "请给我菜单。",
                        "Qǐng gěi wǒ càidān.",
                        "Please give me the menu.",
                        "Also check lǜ and xuéxí."),
                new DraftFlashcard("茶", "chá", "tea", null, null, null, null),
                new DraftFlashcard("米饭", "mǐfàn", "cooked rice", null, null, null, null));
    }

    @Test
    void parsesFiveDraftsAtMaximumBatchSize() {
        String raw = """
                {
                  "drafts": [
                    {"term": "一", "pronunciation": "yī", "meaning": "one"},
                    {"term": "二", "pronunciation": "èr", "meaning": "two"},
                    {"term": "三", "pronunciation": "sān", "meaning": "three"},
                    {"term": "四", "pronunciation": "sì", "meaning": "four"},
                    {"term": "五", "pronunciation": "wǔ", "meaning": "five"}
                  ]
                }""";

        List<DraftFlashcard> drafts = parser.parseAndValidate(raw);

        assertThat(drafts).hasSize(5);
        assertThat(drafts.get(0).term()).isEqualTo("一");
        assertThat(drafts.get(4).term()).isEqualTo("五");
    }

    @Test
    void parsesExactMaximumFieldLengthsAfterTrimming() {
        String maxTerm = "学".repeat(255);
        String maxPronunciation = "a".repeat(255);
        String maxMeaning = "b".repeat(255);
        String maxSentence = "文".repeat(1000);
        String maxSentencePinyin = "p".repeat(2000);
        String maxTranslation = "t".repeat(1000);
        String maxNotes = "n".repeat(2000);

        String raw = """
                {
                  "drafts": [
                    {
                      "term": "\u3000%s  ",
                      "pronunciation": "  %s ",
                      "meaning": " %s\u3000",
                      "exampleSentence": "\u3000%s ",
                      "exampleSentencePinyin": " %s ",
                      "sentenceTranslation": " %s\u3000",
                      "notes": "\u3000%s "
                    }
                  ]
                }""".formatted(
                maxTerm, maxPronunciation, maxMeaning,
                maxSentence, maxSentencePinyin, maxTranslation, maxNotes);

        List<DraftFlashcard> drafts = parser.parseAndValidate(raw);

        assertThat(drafts).containsExactly(new DraftFlashcard(
                maxTerm, maxPronunciation, maxMeaning,
                maxSentence, maxSentencePinyin, maxTranslation, maxNotes));
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {
            "   \u3000",
            "{not valid json",
            "```json\n{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}\n```",
            "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}{}",
            "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]} trailing",
            "{\"drafts\":[{\"term\":\"水\",\"term\":\"茶\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}",
            "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}],\"drafts\":[]}",
            "[]",
            "\"string\"",
            "123",
            "true",
            "null",
            "{}",
            "{\"cards\":[]}",
            "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}],\"note\":\"hi\"}",
            "{\"drafts\":{}}",
            "{\"drafts\":null}",
            "{\"drafts\":\"none\"}",
            "{\"drafts\":[]}",
            "{\"drafts\":["
                    + "{\"term\":\"一\",\"pronunciation\":\"yī\",\"meaning\":\"one\"},"
                    + "{\"term\":\"二\",\"pronunciation\":\"èr\",\"meaning\":\"two\"},"
                    + "{\"term\":\"三\",\"pronunciation\":\"sān\",\"meaning\":\"three\"},"
                    + "{\"term\":\"四\",\"pronunciation\":\"sì\",\"meaning\":\"four\"},"
                    + "{\"term\":\"五\",\"pronunciation\":\"wǔ\",\"meaning\":\"five\"},"
                    + "{\"term\":\"六\",\"pronunciation\":\"liù\",\"meaning\":\"six\"}"
                    + "]}",
            "{\"drafts\":[null]}",
            "{\"drafts\":[\"string\"]}",
            "{\"drafts\":[123]}"
    })
    void rejectsMalformedEnvelopeAndInvalidDraftContainers(String raw) {
        assertInvalidResponse(raw);
    }

    @ParameterizedTest
    @ValueSource(strings = {"id", "languageCode", "createdAt", "extra"})
    void rejectsUnexpectedDraftKeys(String extraKey) {
        String raw = "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\""
                + extraKey + "\":\"unexpected\"}]}";
        assertInvalidResponse(raw);
    }

    @ParameterizedTest
    @MethodSource("wrongFieldTypePayloads")
    void rejectsWrongJsonFieldTypes(String raw) {
        assertInvalidResponse(raw);
    }

    @ParameterizedTest
    @MethodSource("missingOrBlankRequiredFieldPayloads")
    void rejectsMissingNullOrBlankRequiredFields(String raw) {
        assertInvalidResponse(raw);
    }

    @ParameterizedTest
    @MethodSource("overlongFieldPayloads")
    void rejectsFieldsExceedingMaxLengthsAfterTrimming(String raw) {
        assertInvalidResponse(raw);
    }

    @ParameterizedTest
    @MethodSource("partiallyInvalidBatchPayloads")
    void rejectsEntireBatchWhenAnyDraftIsInvalid(String raw) {
        assertInvalidResponse(raw);
    }

    private static Stream<String> wrongFieldTypePayloads() {
        return Stream.of(
                "{\"drafts\":[{\"term\":123,\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":true,\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":[]}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"exampleSentence\":{}}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"exampleSentencePinyin\":42}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"sentenceTranslation\":false}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"notes\":42}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"notes\":[]}]}");
    }

    private static Stream<String> missingOrBlankRequiredFieldPayloads() {
        return Stream.of(
                "{\"drafts\":[{\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":null,\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"   \",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"\u3000\\t\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":null,\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"   \",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"\u3000\",\"meaning\":\"water\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":null}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"  \"}]}",
                "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"\u3000\\n\"}]}");
    }

    private static Stream<String> overlongFieldPayloads() {
        return Stream.of(
                draftJson("term", "学".repeat(256)),
                draftJson("pronunciation", "a".repeat(256)),
                draftJson("meaning", "b".repeat(256)),
                draftJson("exampleSentence", "文".repeat(1001)),
                draftJson("sentenceTranslation", "t".repeat(1001)),
                draftJson("exampleSentencePinyin", "p".repeat(2001)),
                draftJson("notes", "n".repeat(2001)));
    }

    private static Stream<String> partiallyInvalidBatchPayloads() {
        String valid = "{\"term\":\"茶\",\"pronunciation\":\"chá\",\"meaning\":\"tea\"}";
        String missingPronunciation = "{\"term\":\"水\",\"meaning\":\"water\"}";
        String overlongNotes = "{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"notes\":\""
                + "n".repeat(2001) + "\"}";
        String blankMeaning = "{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"\u3000\"}";

        return Stream.of(
                "{\"drafts\":[" + valid + "," + missingPronunciation + "]}",
                "{\"drafts\":[" + valid + "," + overlongNotes + "]}",
                "{\"drafts\":[" + blankMeaning + "," + valid + "]}");
    }

    private static String draftJson(String field, String value) {
        String term = field.equals("term") ? value : "水";
        String pronunciation = field.equals("pronunciation") ? value : "shuǐ";
        String meaning = field.equals("meaning") ? value : "water";
        String base = "{\"term\":\"" + term + "\",\"pronunciation\":\"" + pronunciation
                + "\",\"meaning\":\"" + meaning + "\"";
        if (field.equals("term") || field.equals("pronunciation") || field.equals("meaning")) {
            return "{\"drafts\":[" + base + "}]}";
        }
        return "{\"drafts\":[" + base + ",\"" + field + "\":\"" + value + "\"}]}";
    }

    private static void assertInvalidResponse(String rawJson) {
        assertThatThrownBy(() -> parser.parseAndValidate(rawJson))
                .isInstanceOf(AiException.class)
                .satisfies(ex -> {
                    AiException ai = (AiException) ex;
                    assertThat(ai.status()).isEqualTo(HttpStatus.BAD_GATEWAY);
                    assertThat(ai.code()).isEqualTo("AI_INVALID_RESPONSE");
                    assertThat(ai.getMessage()).isNotBlank();
                });
    }
}
