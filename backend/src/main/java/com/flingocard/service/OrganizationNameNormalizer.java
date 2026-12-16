package com.flingocard.service;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;

final class OrganizationNameNormalizer {
    static final int MAX_NAME_CODE_POINTS = 80;

    private OrganizationNameNormalizer() {}

    record NormalizedName(String displayName, String comparisonKey) {}

    static NormalizedName normalize(
            String rawName, String groupLabel, boolean forbidUnfiled, Map<String, String> fieldErrors) {
        if (rawName == null) {
            fieldErrors.put("name", "Enter a " + groupLabel + " name.");
            return null;
        }
        if (rawName.codePoints().anyMatch(Character::isISOControl)) {
            fieldErrors.put("name", "Control characters are not allowed in names.");
            return null;
        }
        String displayName = rawName.strip();
        if (displayName.isEmpty()) {
            fieldErrors.put("name", "Enter a " + groupLabel + " name.");
            return null;
        }
        if (displayName.codePointCount(0, displayName.length()) > MAX_NAME_CODE_POINTS) {
            fieldErrors.put("name", "Use at most 80 characters.");
            return null;
        }
        String comparisonKey = Normalizer.normalize(displayName.toLowerCase(Locale.ROOT), Normalizer.Form.NFC);
        if (forbidUnfiled && "unfiled".equals(comparisonKey)) {
            fieldErrors.put("name", "Unfiled is reserved for cards without a deck.");
            return null;
        }
        return new NormalizedName(displayName, comparisonKey);
    }
}
