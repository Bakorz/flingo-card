package com.flingocard.dto;

import com.fasterxml.jackson.annotation.JsonInclude;

@JsonInclude(JsonInclude.Include.NON_NULL)
public record AiStatusResponse(
        boolean enabled,
        String provider,
        String notice,
        Integer maxPromptLength) {

    public static AiStatusResponse disabled() {
        return new AiStatusResponse(false, null, null, null);
    }

    public static AiStatusResponse enabled(String provider, String notice, int maxPromptLength) {
        return new AiStatusResponse(true, provider, notice, maxPromptLength);
    }
}
