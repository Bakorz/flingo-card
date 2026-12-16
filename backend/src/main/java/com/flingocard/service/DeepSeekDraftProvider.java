package com.flingocard.service;

import com.flingocard.config.AiProperties;
import com.flingocard.config.AiProperties.DeepSeekProperties;
import java.io.IOException;
import java.io.InputStream;
import java.net.SocketTimeoutException;
import java.net.http.HttpClient;
import java.net.http.HttpTimeoutException;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.http.client.ClientHttpResponse;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Component;
import org.springframework.web.client.ResourceAccessException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import tools.jackson.core.JacksonException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

@Component
@Profile("!fake-ai")
public class DeepSeekDraftProvider implements DraftProvider {
    private static final Logger log = LoggerFactory.getLogger(DeepSeekDraftProvider.class);
    private static final int MAX_RESPONSE_BYTES = 256 * 1024;

    private final DeepSeekProperties deepseek;
    private final ObjectMapper objectMapper;
    private final RestClient restClient;

    public DeepSeekDraftProvider(AiProperties properties, ObjectMapper objectMapper) {
        this.deepseek = properties.deepseek();
        this.objectMapper = objectMapper;
        HttpClient httpClient = HttpClient.newBuilder()
                .connectTimeout(deepseek.connectTimeout())
                .followRedirects(HttpClient.Redirect.NEVER)
                .build();
        JdkClientHttpRequestFactory requestFactory = new JdkClientHttpRequestFactory(httpClient);
        this.restClient = RestClient.builder()
                .baseUrl(deepseek.baseUrl())
                .requestFactory(requestFactory)
                .build();
    }

    @Override
    public boolean isConfigured() {
        return deepseek.hasApiKey();
    }

    @Override
    public String generateDraftsJson(String prompt) {
        if (!isConfigured()) {
            throw AiException.unavailable();
        }
        String requestBody = buildRequestBody(prompt);
        FutureTask<String> exchange = new FutureTask<>(() -> restClient.post()
                .uri("/chat/completions")
                .header(HttpHeaders.AUTHORIZATION, "Bearer " + deepseek.apiKey())
                .contentType(MediaType.APPLICATION_JSON)
                .accept(MediaType.APPLICATION_JSON)
                .body(requestBody)
                .exchange((req, res) -> handleResponse(res)));
        // One budget covers headers and the entire body, even if bytes keep arriving.
        // Interrupting the JDK transport cancels its pending request or closes its streaming body.
        long timeoutNanos = deepseek.readTimeout().toNanos();
        long started = System.nanoTime();
        Thread.ofVirtual().inheritInheritableThreadLocals(false).start(exchange);
        try {
            return exchange.get(timeoutNanos - (System.nanoTime() - started), TimeUnit.NANOSECONDS);
        } catch (TimeoutException ex) {
            exchange.cancel(true);
            throw requestTimedOut();
        } catch (InterruptedException ex) {
            exchange.cancel(true);
            Thread.currentThread().interrupt();
            throw AiException.unavailable();
        } catch (ExecutionException ex) {
            throw exchangeFailure(ex.getCause());
        }
    }

    private static RuntimeException exchangeFailure(Throwable failure) {
        if (failure instanceof ResourceAccessException && isTimeout(failure)) {
            return requestTimedOut();
        }
        if (failure instanceof RestClientException) {
            log.warn("DeepSeek request failed with {}", failure.getClass().getSimpleName());
            return AiException.unavailable();
        }
        if (failure instanceof RuntimeException runtime) {
            return runtime;
        }
        if (failure instanceof Error error) {
            throw error;
        }
        return AiException.unavailable();
    }

    private static AiException requestTimedOut() {
        log.warn("DeepSeek request timed out");
        return AiException.timeout();
    }

    private String buildRequestBody(String prompt) {
        Map<String, Object> payload = new LinkedHashMap<>();
        payload.put("model", deepseek.model());
        payload.put("messages", List.of(
                chatMessage("system", DraftGenerationInstructions.SYSTEM_PROMPT),
                chatMessage("user", prompt == null ? "" : prompt)));
        payload.put("response_format", Map.of("type", "json_object"));
        payload.put("thinking", Map.of("type", "disabled"));
        payload.put("max_tokens", deepseek.maxTokens());
        try {
            return objectMapper.writeValueAsString(payload);
        } catch (JacksonException ex) {
            log.warn("Failed to serialize DeepSeek request payload");
            throw AiException.unavailable();
        }
    }

    private static Map<String, String> chatMessage(String role, String content) {
        Map<String, String> message = new LinkedHashMap<>();
        message.put("role", role);
        message.put("content", content);
        return message;
    }

    private String handleResponse(ClientHttpResponse res) throws IOException {
        // Close before RestClient's cleanup can drain unread error or oversized bodies.
        try (InputStream body = res.getBody()) {
            int status = res.getStatusCode().value();
            if (status == 429) {
                log.warn("DeepSeek request rate-limited with status {}", status);
                throw AiException.rateLimited();
            }
            if (status != 200) {
                log.warn("DeepSeek request failed with status {}", status);
                throw AiException.unavailable();
            }
            return extractContent(readBoundedBody(body));
        }
    }

    private byte[] readBoundedBody(InputStream body) throws IOException {
        if (body == null) {
            throw invalidResponse("empty_body");
        }
        byte[] bytes = body.readNBytes(MAX_RESPONSE_BYTES + 1);
        if (bytes.length > MAX_RESPONSE_BYTES) {
            throw invalidResponse("response_too_large");
        }
        if (bytes.length == 0) {
            throw invalidResponse("empty_body");
        }
        return bytes;
    }

    private String extractContent(byte[] bodyBytes) {
        JsonNode root;
        try {
            root = objectMapper.readTree(bodyBytes);
        } catch (JacksonException ex) {
            throw invalidResponse("invalid_json");
        }

        if (root == null || !root.isObject()) {
            throw invalidResponse("envelope_not_object");
        }
        JsonNode choices = root.get("choices");
        if (choices == null || !choices.isArray() || choices.isEmpty()) {
            throw invalidResponse("missing_or_empty_choices");
        }
        JsonNode firstChoice = choices.get(0);
        if (firstChoice == null || !firstChoice.isObject()) {
            throw invalidResponse("choice_not_object");
        }
        JsonNode finishReason = firstChoice.get("finish_reason");
        if (finishReason == null || !finishReason.isString() || !"stop".equals(finishReason.stringValue())) {
            throw invalidResponse("invalid_finish_reason");
        }
        JsonNode message = firstChoice.get("message");
        if (message == null || !message.isObject()) {
            throw invalidResponse("missing_message");
        }
        JsonNode refusal = message.get("refusal");
        if (refusal != null && !refusal.isNull() && (!refusal.isString() || !refusal.stringValue().isBlank())) {
            throw invalidResponse("model_refusal");
        }
        JsonNode content = message.get("content");
        if (content == null || !content.isString() || content.stringValue().isBlank()) {
            throw invalidResponse("missing_or_blank_content");
        }
        return content.stringValue();
    }

    private AiException invalidResponse(String reason) {
        log.warn("Rejected DeepSeek envelope: {}", reason);
        return AiException.invalidResponse();
    }

    private static boolean isTimeout(Throwable throwable) {
        for (Throwable current = throwable; current != null; current = current.getCause()) {
            if (current instanceof HttpTimeoutException || current instanceof SocketTimeoutException) {
                return true;
            }
        }
        return false;
    }
}
