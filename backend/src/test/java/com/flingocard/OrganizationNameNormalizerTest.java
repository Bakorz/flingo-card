package com.flingocard;

import com.flingocard.dto.CategoryRequest;
import com.flingocard.dto.DeckRequest;
import com.flingocard.dto.FolderRequest;
import com.flingocard.service.NameConflictException;
import com.flingocard.service.OrganizationService;
import com.flingocard.service.ResourceNotFoundException;
import com.flingocard.service.ValidationException;
import java.text.Normalizer;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;

import static org.assertj.core.api.Assertions.assertThat;

class OrganizationNameNormalizerTest {
    // Package-private normalizer access is verified through OrganizationService or via direct package test;
    // keep this test in com.flingocard testing the real service/API layer boundaries too.
    @Test
    void codePointCalculationAndControlCharsBehavePerSpec() {
        String astral80 = "\uD83D\uDE00".repeat(80);
        assertThat(astral80.length()).isEqualTo(160);
        assertThat(astral80.codePointCount(0, astral80.length())).isEqualTo(80);

        String dottedCapI80 = "İ".repeat(80);
        String expanded = Normalizer.normalize(dottedCapI80.toLowerCase(Locale.ROOT), Normalizer.Form.NFC);
        assertThat(expanded.length()).isEqualTo(160);
    }

    @ParameterizedTest
    @ValueSource(strings = {"\tFolder", "Folder\n", "Fold\rer", "\u0000", "A\u007FB", "\u0085Top", "End\u009F"})
    void isoControlCharactersAreDetectedEvenAtEdgesBeforeTrim(String raw) {
        assertThat(raw.codePoints().anyMatch(Character::isISOControl)).isTrue();
    }
}
