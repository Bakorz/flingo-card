package com.flingocard.service;

import com.flingocard.dto.DraftFlashcard;
import com.flingocard.dto.FlashcardRequest;
import jakarta.validation.Validator;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;
import tools.jackson.core.JacksonException;
import tools.jackson.core.StreamReadFeature;
import tools.jackson.databind.DeserializationFeature;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.json.JsonMapper;

@Component
public class DraftResponseParser {
    private static final Logger log = LoggerFactory.getLogger(DraftResponseParser.class);

    public static final int MIN_DRAFTS = 1;
    public static final int MAX_DRAFTS = 5;

    private static final Set<String> ALLOWED_DRAFT_FIELDS = Set.of(
            "term",
            "pronunciation",
            "meaning",
            "exampleSentence",
            "exampleSentencePinyin",
            "sentenceTranslation",
            "notes");

    private static final JsonMapper STRICT_MAPPER = JsonMapper.builder()
            .enable(DeserializationFeature.FAIL_ON_TRAILING_TOKENS)
            .enable(StreamReadFeature.STRICT_DUPLICATE_DETECTION)
            .build();

    private final Validator validator;

    public DraftResponseParser(Validator validator) {
        this.validator = validator;
    }

    public List<DraftFlashcard> parseAndValidate(String rawJson) {
        if (rawJson == null || rawJson.isBlank()) {
            throw invalid("empty_payload");
        }

        JsonNode root;
        try {
            root = STRICT_MAPPER.readTree(rawJson);
        } catch (JacksonException failure) {
            throw invalid("invalid_json");
        }

        if (root == null || !root.isObject() || root.size() != 1 || !root.has("drafts")) {
            throw invalid("invalid_envelope");
        }

        JsonNode draftsNode = root.get("drafts");
        if (draftsNode == null || !draftsNode.isArray()) {
            throw invalid("drafts_not_array");
        }

        int count = draftsNode.size();
        if (count < MIN_DRAFTS || count > MAX_DRAFTS) {
            throw invalid("invalid_draft_count");
        }

        List<DraftFlashcard> parsed = new ArrayList<>(count);
        for (JsonNode item : draftsNode) {
            parsed.add(parseDraft(item));
        }
        return List.copyOf(parsed);
    }

    private DraftFlashcard parseDraft(JsonNode item) {
        if (item == null || !item.isObject()) {
            throw invalid("draft_not_object");
        }
        for (String key : item.propertyNames()) {
            if (!ALLOWED_DRAFT_FIELDS.contains(key)) {
                throw invalid("unexpected_draft_field");
            }
        }

        FlashcardRequest normalized = new FlashcardRequest(
                requireStrictString(item, "term"),
                requireStrictString(item, "pronunciation"),
                requireStrictString(item, "meaning"),
                optionalStrictString(item, "exampleSentence"),
                optionalStrictString(item, "exampleSentencePinyin"),
                optionalStrictString(item, "sentenceTranslation"),
                optionalStrictString(item, "notes"));

        if (!validator.validate(normalized).isEmpty()) {
            throw invalid("constraint_violation");
        }

        return DraftFlashcard.from(normalized);
    }

    private String requireStrictString(JsonNode obj, String field) {
        JsonNode node = obj.get(field);
        if (node == null || !node.isString()) {
            throw invalid("invalid_required_field");
        }
        return node.stringValue();
    }

    private String optionalStrictString(JsonNode obj, String field) {
        JsonNode node = obj.get(field);
        if (node == null || node.isNull()) {
            return null;
        }
        if (!node.isString()) {
            throw invalid("invalid_optional_field");
        }
        return node.stringValue();
    }

    private AiException invalid(String reason) {
        log.warn("Rejected AI draft payload: {}", reason);
        return AiException.invalidResponse();
    }
}
