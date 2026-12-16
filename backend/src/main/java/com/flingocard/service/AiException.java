package com.flingocard.service;

import org.springframework.http.HttpStatus;

public class AiException extends RuntimeException {
    private final HttpStatus status;
    private final String code;

    private AiException(HttpStatus status, String code, String message) {
        super(message);
        this.status = status;
        this.code = code;
    }

    public HttpStatus status() {
        return status;
    }

    public String code() {
        return code;
    }

    public static AiException unavailable() {
        return new AiException(
                HttpStatus.SERVICE_UNAVAILABLE,
                "AI_UNAVAILABLE",
                "Draft generation is currently unavailable. You can create a flashcard manually instead.");
    }

    public static AiException rateLimited() {
        return new AiException(
                HttpStatus.TOO_MANY_REQUESTS,
                "AI_RATE_LIMITED",
                "Draft generation is busy or temporarily limited. Please wait a moment and try again.");
    }

    public static AiException timeout() {
        return new AiException(
                HttpStatus.GATEWAY_TIMEOUT,
                "AI_TIMEOUT",
                "Draft generation timed out before completing. Please try again or create a card manually.");
    }

    public static AiException invalidResponse() {
        return new AiException(
                HttpStatus.BAD_GATEWAY,
                "AI_INVALID_RESPONSE",
                "Draft generation returned an unusable response. Revise your request or create a card manually.");
    }
}
