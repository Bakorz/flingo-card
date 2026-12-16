package com.flingocard.service;

import com.flingocard.config.AiProperties;
import com.flingocard.dto.AiStatusResponse;
import com.flingocard.dto.GenerateDraftsRequest;
import com.flingocard.dto.GenerateDraftsResponse;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;
import java.util.concurrent.atomic.AtomicBoolean;
import org.springframework.stereotype.Service;

@Service
public class AiGenerationService {
    public static final String PROVIDER_NAME = "DeepSeek";
    public static final String APPROVED_NOTICE =
            "Your prompt and FlingoCard's generation instructions are sent to DeepSeek "
                    + "(api.deepseek.com, servers in China). Your saved flashcards and search history "
                    + "are never sent. DeepSeek may retain or use API inputs under its Open Platform terms, "
                    + "and each request uses your configured prepaid API balance. Avoid entering personal "
                    + "or sensitive information.";

    private final AiProperties properties;
    private final DraftProvider provider;
    private final DraftResponseParser parser;
    private final Clock clock;
    private final AtomicBoolean inFlight = new AtomicBoolean(false);
    private final Deque<Instant> requestTimestamps = new ArrayDeque<>();

    public AiGenerationService(
            AiProperties properties,
            DraftProvider provider,
            DraftResponseParser parser,
            Clock clock) {
        this.properties = properties;
        this.provider = provider;
        this.parser = parser;
        this.clock = clock;
    }

    public boolean isEnabled() {
        return properties.enabled() && provider.isConfigured();
    }

    public AiStatusResponse status() {
        if (!isEnabled()) {
            return AiStatusResponse.disabled();
        }
        return AiStatusResponse.enabled(PROVIDER_NAME, APPROVED_NOTICE, properties.maxPromptLength());
    }

    public GenerateDraftsResponse generate(GenerateDraftsRequest request) {
        if (!isEnabled()) {
            throw AiException.unavailable();
        }
        if (!inFlight.compareAndSet(false, true)) {
            throw AiException.rateLimited();
        }
        try {
            consumeRateLimitSlot();
            String rawJson = provider.generateDraftsJson(request.prompt());
            return new GenerateDraftsResponse(parser.parseAndValidate(rawJson));
        } finally {
            inFlight.set(false);
        }
    }

    private void consumeRateLimitSlot() {
        Instant now = clock.instant();
        Instant cutoff = now.minus(properties.rateLimitWindow());
        synchronized (requestTimestamps) {
            while (!requestTimestamps.isEmpty() && !requestTimestamps.peekFirst().isAfter(cutoff)) {
                requestTimestamps.removeFirst();
            }
            if (requestTimestamps.size() >= properties.rateLimitRequests()) {
                throw AiException.rateLimited();
            }
            requestTimestamps.addLast(now);
        }
    }
}
