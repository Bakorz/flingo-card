package com.flingocard.dto;

import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import tools.jackson.core.JacksonException;
import tools.jackson.core.JsonParser;
import tools.jackson.core.JsonToken;
import tools.jackson.databind.DeserializationContext;
import tools.jackson.databind.ValueDeserializer;
import tools.jackson.databind.exc.MismatchedInputException;

public final class FlashcardOrganizationRequestDeserializer extends ValueDeserializer<FlashcardOrganizationRequest> {
    @Override
    public FlashcardOrganizationRequest deserialize(JsonParser parser, DeserializationContext context)
            throws JacksonException {
        if (parser.currentToken() == null) {
            parser.nextToken();
        }
        if (parser.currentToken() != JsonToken.START_OBJECT) {
            throw MismatchedInputException.from(
                    parser, FlashcardOrganizationRequest.class, "Expected JSON object.");
        }

        Long deckId = null;
        List<Long> categoryIds = null;
        boolean seenDeckId = false;
        boolean seenCategoryIds = false;

        while (parser.nextToken() != JsonToken.END_OBJECT) {
            if (parser.currentToken() != JsonToken.PROPERTY_NAME) {
                throw MismatchedInputException.from(
                        parser, FlashcardOrganizationRequest.class, "Expected JSON property name.");
            }
            String field = parser.currentName();
            JsonToken valueToken = parser.nextToken();
            if ("deckId".equals(field)) {
                if (seenDeckId) {
                    throw MismatchedInputException.from(
                            parser, FlashcardOrganizationRequest.class, "Duplicate field 'deckId'.");
                }
                seenDeckId = true;
                deckId = readNullableExactLong(parser, valueToken);
            } else if ("categoryIds".equals(field)) {
                if (seenCategoryIds) {
                    throw MismatchedInputException.from(
                            parser, FlashcardOrganizationRequest.class, "Duplicate field 'categoryIds'.");
                }
                seenCategoryIds = true;
                categoryIds = readCategoryIds(parser, valueToken);
            } else {
                throw MismatchedInputException.from(
                        parser, FlashcardOrganizationRequest.class, "Unknown field '" + field + "'.");
            }
        }

        if (!seenDeckId || !seenCategoryIds) {
            throw MismatchedInputException.from(
                    parser,
                    FlashcardOrganizationRequest.class,
                    "Both 'deckId' and 'categoryIds' fields are required.");
        }
        return new FlashcardOrganizationRequest(deckId, categoryIds);
    }

    private static List<Long> readCategoryIds(JsonParser parser, JsonToken valueToken) throws JacksonException {
        if (valueToken == JsonToken.VALUE_NULL) {
            return null;
        }
        if (valueToken != JsonToken.START_ARRAY) {
            throw MismatchedInputException.from(
                    parser, List.class, "Expected array or null for 'categoryIds'.");
        }
        List<Long> values = new ArrayList<>();
        while (parser.nextToken() != JsonToken.END_ARRAY) {
            values.add(readNullableExactLong(parser, parser.currentToken()));
        }
        return Collections.unmodifiableList(values);
    }

    private static Long readNullableExactLong(JsonParser parser, JsonToken valueToken) throws JacksonException {
        if (valueToken == JsonToken.VALUE_NULL) {
            return null;
        }
        if (valueToken != JsonToken.VALUE_NUMBER_INT) {
            throw MismatchedInputException.from(
                    parser, Long.class, "Expected null or an exact 64-bit integer.");
        }
        JsonParser.NumberType numberType = parser.getNumberType();
        if (numberType != JsonParser.NumberType.INT && numberType != JsonParser.NumberType.LONG) {
            throw MismatchedInputException.from(
                    parser, Long.class, "Integer value is out of 64-bit range.");
        }
        return parser.getLongValue();
    }
}
