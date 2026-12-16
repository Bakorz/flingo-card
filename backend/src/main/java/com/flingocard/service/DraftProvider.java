package com.flingocard.service;

public interface DraftProvider {
    boolean isConfigured();

    String generateDraftsJson(String prompt);
}
