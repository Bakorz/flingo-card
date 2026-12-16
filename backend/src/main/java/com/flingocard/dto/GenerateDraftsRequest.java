package com.flingocard.dto;

import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;

public record GenerateDraftsRequest(
        @NotBlank(message = "Enter a word, topic, or request to generate drafts.")
        @Size(max = MAX_PROMPT_LENGTH, message = "Use at most {max} characters for your request.")
        String prompt) {

    public static final int MAX_PROMPT_LENGTH = 500;

    public GenerateDraftsRequest {
        prompt = prompt == null || prompt.isBlank() ? null : prompt.strip();
    }
}
