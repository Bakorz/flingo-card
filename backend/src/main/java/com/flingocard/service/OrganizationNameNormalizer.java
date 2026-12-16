package com.flingocard.service;

import java.text.Normalizer;
import java.util.Locale;
import java.util.Map;

public final class OrganizationNameNormalizer {
    public static final int MAX_NAME_CODE_POINTS = 80;

    // Unicode Zs, Zl, Zp and BOM. Share the exact set with PostgreSQL btrim on legacy keys.
    static final String BOUNDARY_WHITESPACE = " \u00A0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006"
            + "\u2007\u2008\u2009\u200A\u2028\u2029\u202F\u205F\u3000\uFEFF";

    private OrganizationNameNormalizer() {}

    public record NormalizedName(String displayName, String comparisonKey) {}

    public static NormalizedName normalize(
            String rawName, String groupLabel, boolean forbidUnfiled, Map<String, String> fieldErrors) {
        if (rawName == null) {
            fieldErrors.put("name", "Enter a " + groupLabel + " name.");
            return null;
        }
        if (rawName.codePoints().anyMatch(Character::isISOControl)) {
            fieldErrors.put("name", "Control characters are not allowed in names.");
            return null;
        }
        String displayName = trimBoundaryWhitespace(rawName);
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

    public static String trimBoundaryWhitespace(String value) {
        if (value == null) {
            return null;
        }
        int start = 0;
        int end = value.length();
        while (start < end) {
            int cp = value.codePointAt(start);
            if (!isBoundaryWhitespace(cp)) {
                break;
            }
            start += Character.charCount(cp);
        }
        while (end > start) {
            int cp = value.codePointBefore(end);
            if (!isBoundaryWhitespace(cp)) {
                break;
            }
            end -= Character.charCount(cp);
        }
        return value.substring(start, end);
    }

    private static boolean isBoundaryWhitespace(int cp) {
        return BOUNDARY_WHITESPACE.indexOf(cp) >= 0;
    }
}
