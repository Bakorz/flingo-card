package com.flingocard;

import com.flingocard.service.OrganizationNameNormalizer;
import com.flingocard.service.OrganizationNameNormalizer.NormalizedName;
import java.text.Normalizer;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.NullSource;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class OrganizationNameNormalizerTest {
    @Test
    void codePointCalculationAndControlCharsBehavePerSpec() {
        String astral80 = "\uD83D\uDE00".repeat(80);
        assertThat(astral80.length()).isEqualTo(160);
        assertThat(astral80.codePointCount(0, astral80.length())).isEqualTo(80);
        assertThat(OrganizationNameNormalizer.MAX_NAME_CODE_POINTS).isEqualTo(80);

        String dottedCapI80 = "İ".repeat(80);
        String expanded = Normalizer.normalize(dottedCapI80.toLowerCase(Locale.ROOT), Normalizer.Form.NFC);
        assertThat(expanded.length()).isEqualTo(160);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\tFolder", "Folder\n", "Fold\rer", "\u0000", "A\u007FB", "\u0085Top", "End\u009F", "\u00A0\tFolder\uFEFF"})
    void isoControlCharactersAreDetectedEvenAtEdgesBeforeTrim(String raw) {
        assertThat(raw.codePoints().anyMatch(Character::isISOControl)).isTrue();
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        assertThat(OrganizationNameNormalizer.normalize(raw, "folder", false, fieldErrors)).isNull();
        assertThat(fieldErrors).containsExactlyEntriesOf(Map.of("name", "Control characters are not allowed in names."));
    }

    @ParameterizedTest
    @NullSource
    @ValueSource(strings = {
        "",
        "   ",
        "\u00A0",
        "\u2007",
        "\u202F",
        "\u2028",
        "\u2029",
        "\u3000",
        "\uFEFF",
        " \u00A0\u202F\u3000\uFEFF "
    })
    void rejectsNullAsciiAndUnicodeBlanks(String raw) {
        Map<String, String> fieldErrors = new LinkedHashMap<>();
        NormalizedName result = OrganizationNameNormalizer.normalize(raw, "folder", false, fieldErrors);
        assertThat(result).isNull();
        assertThat(fieldErrors).containsExactlyEntriesOf(Map.of("name", "Enter a folder name."));
    }

    @Test
    void trimsBoundaryUnicodeWhitespaceAndBomWhilePreservingInternalWhitespace() {
        Map<String, String> paddedErrors = new LinkedHashMap<>();
        NormalizedName padded = OrganizationNameNormalizer.normalize(
                "\u00A0\uFEFF HSK 1 \u3000\u202F", "folder", false, paddedErrors);
        assertThat(paddedErrors).isEmpty();
        assertThat(padded).isEqualTo(new NormalizedName("HSK 1", "hsk 1"));

        Map<String, String> separatorErrors = new LinkedHashMap<>();
        NormalizedName separators = OrganizationNameNormalizer.normalize(
                "\u2007\u2028\u2029 茶 \uFEFF\u00A0", "category", false, separatorErrors);
        assertThat(separatorErrors).isEmpty();
        assertThat(separators).isEqualTo(new NormalizedName("茶", "茶"));

        Map<String, String> internalNbspErrors = new LinkedHashMap<>();
        NormalizedName internalNbsp = OrganizationNameNormalizer.normalize(
                "\u00A0HSK\u00A01\uFEFF", "deck", true, internalNbspErrors);
        assertThat(internalNbspErrors).isEmpty();
        assertThat(internalNbsp).isEqualTo(new NormalizedName("HSK\u00A01", "hsk\u00a01"));

        Map<String, String> internalBomErrors = new LinkedHashMap<>();
        NormalizedName internalBom = OrganizationNameNormalizer.normalize(
                "A\uFEFFB", "folder", false, internalBomErrors);
        assertThat(internalBomErrors).isEmpty();
        assertThat(internalBom).isEqualTo(new NormalizedName("A\uFEFFB", "a\ufeffb"));
    }

    @Test
    void rejectsPaddedUnfiledForDecksOnly() {
        for (String raw : List.of("Unfiled", "  UNFILED  ", "\u00A0UNFILED\uFEFF", "\u3000unfiled\u202F")) {
            Map<String, String> deckErrors = new LinkedHashMap<>();
            assertThat(OrganizationNameNormalizer.normalize(raw, "deck", true, deckErrors)).isNull();
            assertThat(deckErrors).containsExactlyEntriesOf(
                    Map.of("name", "Unfiled is reserved for cards without a deck."));

            Map<String, String> folderErrors = new LinkedHashMap<>();
            NormalizedName folderName = OrganizationNameNormalizer.normalize(raw, "folder", false, folderErrors);
            assertThat(folderErrors).isEmpty();
            assertThat(folderName).isNotNull();
            assertThat(folderName.comparisonKey()).isEqualTo("unfiled");
        }
    }

    @Test
    void normalizesComparisonKeyWithNfcAndLocaleRootWhilePreservingDisplayName() {
        Map<String, String> nfcErrors = new LinkedHashMap<>();
        NormalizedName nfc = OrganizationNameNormalizer.normalize("Café", "category", false, nfcErrors);
        assertThat(nfcErrors).isEmpty();
        assertThat(nfc).isEqualTo(new NormalizedName("Café", "café"));

        Map<String, String> nfdErrors = new LinkedHashMap<>();
        NormalizedName nfd = OrganizationNameNormalizer.normalize("\u00A0cafe\u0301\uFEFF", "category", false, nfdErrors);
        assertThat(nfdErrors).isEmpty();
        assertThat(nfd).isEqualTo(new NormalizedName("cafe\u0301", "café"));

        Map<String, String> dottedIErrors = new LinkedHashMap<>();
        NormalizedName dottedI = OrganizationNameNormalizer.normalize("İ", "folder", false, dottedIErrors);
        assertThat(dottedIErrors).isEmpty();
        assertThat(dottedI).isEqualTo(new NormalizedName("İ", "i\u0307"));
    }

    @Test
    void enforces80CodePointLimitAfterTrimming() {
        String astral80 = "\uD83D\uDE00".repeat(80);
        Map<String, String> exactAstralErrors = new LinkedHashMap<>();
        NormalizedName exactAstral = OrganizationNameNormalizer.normalize(
                "\u00A0\uFEFF" + astral80 + "\u3000", "folder", false, exactAstralErrors);
        assertThat(exactAstralErrors).isEmpty();
        assertThat(exactAstral).isEqualTo(new NormalizedName(astral80, astral80));

        Map<String, String> overAstralErrors = new LinkedHashMap<>();
        assertThat(OrganizationNameNormalizer.normalize("\uD83D\uDE00".repeat(81), "folder", false, overAstralErrors))
                .isNull();
        assertThat(overAstralErrors).containsExactlyEntriesOf(Map.of("name", "Use at most 80 characters."));

        Map<String, String> overAsciiErrors = new LinkedHashMap<>();
        assertThat(OrganizationNameNormalizer.normalize("a".repeat(81), "folder", false, overAsciiErrors)).isNull();
        assertThat(overAsciiErrors).containsExactlyEntriesOf(Map.of("name", "Use at most 80 characters."));
    }

    @Test
    void trimBoundaryWhitespaceTrimsOnlyUnicodeSeparatorsAndBom() {
        assertThat(OrganizationNameNormalizer.trimBoundaryWhitespace(null)).isNull();
        assertThat(OrganizationNameNormalizer.trimBoundaryWhitespace("")).isEmpty();
        assertThat(OrganizationNameNormalizer.trimBoundaryWhitespace(" \u00A0\u2007\u202F\u2028\u2029\u3000\uFEFF "))
                .isEmpty();
        assertThat(OrganizationNameNormalizer.trimBoundaryWhitespace("\u00A0\uFEFF\uD83D\uDE00\u00A0A\u202F\u3000"))
                .isEqualTo("\uD83D\uDE00\u00A0A");
        assertThat(OrganizationNameNormalizer.trimBoundaryWhitespace("\tHSK 1\n")).isEqualTo("\tHSK 1\n");
    }
}
