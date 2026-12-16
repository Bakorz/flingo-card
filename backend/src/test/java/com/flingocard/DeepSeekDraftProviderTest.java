package com.flingocard;

import com.flingocard.config.AiProperties;
import com.flingocard.config.AiProperties.DeepSeekProperties;
import com.flingocard.config.AiProperties.FakeProperties;
import com.flingocard.dto.DraftFlashcard;
import com.flingocard.dto.GenerateDraftsRequest;
import com.flingocard.service.AiException;
import com.flingocard.service.AiGenerationService;
import com.flingocard.service.DeepSeekDraftProvider;
import com.flingocard.service.DraftGenerationInstructions;
import com.flingocard.service.DraftResponseParser;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpHandler;
import com.sun.net.httpserver.HttpServer;
import jakarta.validation.Validation;
import java.io.BufferedInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.net.SocketException;
import java.net.SocketTimeoutException;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Duration;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.FutureTask;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import java.util.stream.Stream;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.NullAndEmptySource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpStatus;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;
import tools.jackson.databind.json.JsonMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.junit.jupiter.api.Assertions.assertThrows;

@ExtendWith(OutputCaptureExtension.class)
class DeepSeekDraftProviderTest {
    private static final String API_KEY = "sk-secret-test-key-999";
    private static final String PROMPT = "Give me five beginner words for ordering lunch.";
    private static final String SECRET_ERROR_BODY = "secret-balance-zero-detail";
    private static final String SECRET_KEY_ERROR_BODY = "invalid key " + API_KEY;
    private static final String TWO_DRAFTS_CONTENT_JSON = """
            {
              "drafts": [
                {
                  "term": "菜单",
                  "pronunciation": "càidān",
                  "meaning": "menu",
                  "exampleSentence": "请给我菜单。",
                  "exampleSentencePinyin": "Qǐng gěi wǒ càidān.",
                  "sentenceTranslation": "Please give me the menu.",
                  "notes": null
                },
                {
                  "term": "茶",
                  "pronunciation": "chá",
                  "meaning": "tea"
                }
              ]
            }""";

    private static final ObjectMapper OBJECT_MAPPER = JsonMapper.builder().build();

    private final AtomicInteger requestCount = new AtomicInteger(0);
    private final List<CountDownLatch> pendingLatches = new CopyOnWriteArrayList<>();
    private HttpServer server;

    @AfterEach
    void tearDown() {
        for (CountDownLatch latch : pendingLatches) {
            latch.countDown();
        }
        pendingLatches.clear();
        if (server != null) {
            server.stop(0);
            server = null;
        }
    }

    @ParameterizedTest
    @NullAndEmptySource
    @ValueSource(strings = {"   ", "\t\n"})
    void blankOrWhitespaceApiKeyThrows503WithoutNetworkCall(String rawApiKey, CapturedOutput output)
            throws IOException {
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            sendResponse(exchange, 200, "application/json", "{}");
        });

        DeepSeekDraftProvider provider = provider(rawApiKey, baseUrl, Duration.ofSeconds(2));

        assertThat(provider.isConfigured()).isFalse();
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));
        assertThat(ex.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(ex.code()).isEqualTo("AI_UNAVAILABLE");
        assertThat(requestCount.get()).isZero();
        assertNoSecretsLogged(output);
    }

    @Test
    void valid200EnvelopeVerifiesHttpPayloadParsesDraftsAndLogsNoSecrets(CapturedOutput output)
            throws IOException {
        AtomicReference<String> methodRef = new AtomicReference<>();
        AtomicReference<String> pathRef = new AtomicReference<>();
        AtomicReference<String> authHeaderRef = new AtomicReference<>();
        AtomicReference<String> contentTypeRef = new AtomicReference<>();
        AtomicReference<String> acceptRef = new AtomicReference<>();
        AtomicReference<String> bodyRef = new AtomicReference<>();

        String envelopeJson = OBJECT_MAPPER.writeValueAsString(Map.of(
                "id", "chatcmpl-test-1",
                "choices", List.of(Map.of(
                        "index", 0,
                        "finish_reason", "stop",
                        "message", Map.of(
                                "role", "assistant",
                                "content", TWO_DRAFTS_CONTENT_JSON)))));

        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            methodRef.set(exchange.getRequestMethod());
            pathRef.set(exchange.getRequestURI().getPath());
            authHeaderRef.set(exchange.getRequestHeaders().getFirst(HttpHeaders.AUTHORIZATION));
            contentTypeRef.set(exchange.getRequestHeaders().getFirst(HttpHeaders.CONTENT_TYPE));
            acceptRef.set(exchange.getRequestHeaders().getFirst(HttpHeaders.ACCEPT));
            bodyRef.set(new String(drainRequestBody(exchange), StandardCharsets.UTF_8));
            sendResponse(exchange, 200, "application/json; charset=utf-8", envelopeJson);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofSeconds(2));

        assertThat(provider.isConfigured()).isTrue();
        String draftsJson = provider.generateDraftsJson(PROMPT);

        assertThat(requestCount.get()).isEqualTo(1);
        assertThat(methodRef.get()).isEqualTo("POST");
        assertThat(pathRef.get()).isEqualTo("/chat/completions");
        assertThat(authHeaderRef.get()).isEqualTo("Bearer " + API_KEY);
        assertThat(contentTypeRef.get()).isNotNull();
        assertThat(contentTypeRef.get().toLowerCase(Locale.ROOT)).contains("application/json");
        assertThat(acceptRef.get()).isNotNull();
        assertThat(acceptRef.get().toLowerCase(Locale.ROOT)).contains("application/json");

        JsonNode requestJson = OBJECT_MAPPER.readTree(bodyRef.get());
        assertThat(requestJson.propertyNames())
                .containsExactly("model", "messages", "response_format", "thinking", "max_tokens");
        assertThat(requestJson.get("model").stringValue()).isEqualTo("deepseek-flash");
        assertThat(requestJson.get("response_format").get("type").stringValue()).isEqualTo("json_object");
        assertThat(requestJson.get("thinking").get("type").stringValue()).isEqualTo("disabled");
        assertThat(requestJson.get("max_tokens").intValue()).isEqualTo(2000);

        JsonNode messages = requestJson.get("messages");
        assertThat(messages.isArray()).isTrue();
        assertThat(messages.size()).isEqualTo(2);
        assertThat(messages.get(0).propertyNames()).containsExactlyInAnyOrder("role", "content");
        assertThat(messages.get(0).get("role").stringValue()).isEqualTo("system");
        assertThat(messages.get(0).get("content").stringValue()).isEqualTo(DraftGenerationInstructions.SYSTEM_PROMPT);
        assertThat(messages.get(1).propertyNames()).containsExactlyInAnyOrder("role", "content");
        assertThat(messages.get(1).get("role").stringValue()).isEqualTo("user");
        assertThat(messages.get(1).get("content").stringValue()).isEqualTo(PROMPT);

        try (var factory = Validation.buildDefaultValidatorFactory()) {
            DraftResponseParser parser = new DraftResponseParser(factory.getValidator());
            List<DraftFlashcard> drafts = parser.parseAndValidate(draftsJson);
            assertThat(drafts).hasSize(2);
            assertThat(drafts.get(0).term()).isEqualTo("菜单");
            assertThat(drafts.get(0).pronunciation()).isEqualTo("càidān");
            assertThat(drafts.get(0).meaning()).isEqualTo("menu");
            assertThat(drafts.get(0).exampleSentencePinyin()).isEqualTo("Qǐng gěi wǒ càidān.");
            assertThat(drafts.get(1).term()).isEqualTo("茶");
            assertThat(drafts.get(1).pronunciation()).isEqualTo("chá");
            assertThat(drafts.get(1).meaning()).isEqualTo("tea");
        }

        assertNoSecretsLogged(output);
    }

    @ParameterizedTest
    @ValueSource(strings = {"null", "\"  \""})
    void valid200EnvelopeWithNullOrBlankRefusalIsAccepted(String refusalJsonLiteral, CapturedOutput output)
            throws IOException {
        String envelopeJson = """
                {
                  "choices": [
                    {
                      "finish_reason": "stop",
                      "message": {
                        "role": "assistant",
                        "refusal": %s,
                        "content": "{\\"drafts\\":[{\\"term\\":\\"水\\",\\"pronunciation\\":\\"shuǐ\\",\\"meaning\\":\\"water\\"}]}"
                      }
                    }
                  ]
                }""".formatted(refusalJsonLiteral);
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            sendResponse(exchange, 200, "application/json", envelopeJson);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofSeconds(2));
        String draftsJson = provider.generateDraftsJson(PROMPT);

        assertThat(requestCount.get()).isEqualTo(1);
        assertThat(draftsJson).contains("\"pronunciation\":\"shuǐ\"");
        assertNoSecretsLogged(output);
    }

    @ParameterizedTest
    @ValueSource(ints = {401, 402, 403, 500, 502, 503})
    void upstreamFailureStatusesMapTo503WithoutRetriesOrBodyLeak(int status, CapturedOutput output)
            throws IOException {
        String errorBody = "{\"error\":{\"message\":\"" + SECRET_ERROR_BODY + " " + SECRET_KEY_ERROR_BODY + "\"}}";
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            sendResponse(exchange, status, "application/json", errorBody);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofSeconds(2));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));

        assertThat(ex.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(ex.code()).isEqualTo("AI_UNAVAILABLE");
        assertThat(ex.getMessage())
                .doesNotContain(SECRET_ERROR_BODY)
                .doesNotContain(SECRET_KEY_ERROR_BODY)
                .doesNotContain(API_KEY)
                .doesNotContain(PROMPT);
        assertThat(requestCount.get()).isEqualTo(1);
        assertNoSecretsLogged(output);
    }

    @Test
    void redirectResponseIsNotFollowedAndMapsTo503WithoutRetries(CapturedOutput output) throws IOException {
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            exchange.getResponseHeaders().set(HttpHeaders.LOCATION, "http://127.0.0.1/redirected");
            sendResponse(exchange, 302, "text/plain", SECRET_ERROR_BODY);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofSeconds(2));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));

        assertThat(ex.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(ex.code()).isEqualTo("AI_UNAVAILABLE");
        assertThat(requestCount.get()).isEqualTo(1);
        assertNoSecretsLogged(output);
    }

    @Test
    void rateLimit429MapsTo429WithoutReadingStalledErrorBody(CapturedOutput output) throws IOException {
        byte[] errorBody = (SECRET_ERROR_BODY + " " + SECRET_KEY_ERROR_BODY).getBytes(StandardCharsets.UTF_8);
        CountDownLatch releaseHandler = new CountDownLatch(1);
        pendingLatches.add(releaseHandler);
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            sendIncompleteResponse(exchange, 429, errorBody, releaseHandler);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofMillis(700));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));

        assertThat(ex.status()).isEqualTo(HttpStatus.TOO_MANY_REQUESTS);
        assertThat(ex.code()).isEqualTo("AI_RATE_LIMITED");
        assertThat(ex.getMessage())
                .doesNotContain(SECRET_ERROR_BODY)
                .doesNotContain(SECRET_KEY_ERROR_BODY)
                .doesNotContain(API_KEY);
        assertThat(requestCount.get()).isEqualTo(1);
        assertNoSecretsLogged(output);
    }

    @Test
    void readTimeoutMapsTo504WithoutRetriesOrLeak(CapturedOutput output) throws IOException {
        CountDownLatch releaseHandler = new CountDownLatch(1);
        pendingLatches.add(releaseHandler);

        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            try {
                releaseHandler.await(3, TimeUnit.SECONDS);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
            sendResponse(exchange, 200, "application/json", "{}");
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofMillis(250));
        AiException ex;
        try {
            ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));
        } finally {
            releaseHandler.countDown();
        }

        assertThat(ex.status()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(ex.code()).isEqualTo("AI_TIMEOUT");
        assertThat(requestCount.get()).isEqualTo(1);
        assertThat(output.getAll())
                .doesNotContain("127.0.0.1")
                .doesNotContain("/chat/completions");
        assertNoSecretsLogged(output);
    }

    @Test
    void partialBodyStallMapsTo504AndNextGenerationSucceeds(CapturedOutput output) throws IOException {
        CountDownLatch firstByteFlushed = new CountDownLatch(1);
        CountDownLatch releaseHandler = new CountDownLatch(1);
        pendingLatches.add(releaseHandler);
        String validEnvelope = OBJECT_MAPPER.writeValueAsString(Map.of("choices", List.of(Map.of(
                "finish_reason", "stop", "message", Map.of("content", TWO_DRAFTS_CONTENT_JSON)))));

        String baseUrl = startServer(exchange -> {
            int attempt = requestCount.incrementAndGet();
            drainRequestBody(exchange);
            if (attempt > 1) {
                sendResponse(exchange, 200, "application/json", validEnvelope);
                return;
            }
            try (exchange) {
                exchange.getResponseHeaders().set(HttpHeaders.CONTENT_TYPE, "application/json");
                exchange.sendResponseHeaders(200, 2);
                OutputStream body = exchange.getResponseBody();
                body.write('{');
                body.flush();
                firstByteFlushed.countDown();
                if (!releaseHandler.await(4, TimeUnit.SECONDS)) {
                    // Bound a broken client's wait. Closing before the advertised length is a transport failure.
                    return;
                }
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        });

        AiProperties properties = properties(API_KEY, baseUrl, Duration.ofMillis(700));
        try (var validatorFactory = Validation.buildDefaultValidatorFactory()) {
            AiGenerationService service = new AiGenerationService(properties,
                    new DeepSeekDraftProvider(properties, OBJECT_MAPPER),
                    new DraftResponseParser(validatorFactory.getValidator()), Clock.systemUTC());
            GenerateDraftsRequest request = new GenerateDraftsRequest(PROMPT);

            AiException ex;
            try {
                ex = assertThrows(AiException.class, () -> service.generate(request));
            } finally {
                releaseHandler.countDown();
            }
            assertThat(firstByteFlushed.getCount()).isZero();
            assertThat(ex.status()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
            assertThat(ex.code()).isEqualTo("AI_TIMEOUT");
            assertThat(ex.getMessage()).doesNotContain(API_KEY, PROMPT);
            assertThat(requestCount.get()).isEqualTo(1);

            assertThat(service.generate(request).drafts()).extracting(DraftFlashcard::term)
                    .containsExactly("菜单", "茶");
            assertThat(requestCount.get()).isEqualTo(2);
        }
        assertNoSecretsLogged(output);
    }

    @Test
    void responseDeadlineDoesNotResetWhenMoreBytesArrive(CapturedOutput output) throws IOException {
        byte[] envelope = OBJECT_MAPPER.writeValueAsBytes(Map.of("choices", List.of(Map.of(
                "finish_reason", "stop", "message", Map.of("content", TWO_DRAFTS_CONTENT_JSON)))));
        AtomicInteger bytesFlushed = new AtomicInteger();
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            try (exchange) {
                exchange.sendResponseHeaders(200, envelope.length);
                OutputStream out = exchange.getResponseBody();
                for (int i = 0; i < 20; i++) {
                    out.write(envelope[i]);
                    out.flush();
                    bytesFlushed.incrementAndGet();
                    Thread.sleep(100);
                }
                out.write(envelope, 20, envelope.length - 20);
            } catch (IOException ignored) {
                // A deadline can abort the connection before the remaining valid JSON is sent.
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofMillis(800));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));
        assertThat(bytesFlushed.get()).isGreaterThan(1);
        assertThat(ex.status()).isEqualTo(HttpStatus.GATEWAY_TIMEOUT);
        assertThat(ex.code()).isEqualTo("AI_TIMEOUT");
        assertThat(requestCount.get()).isEqualTo(1);
        assertNoSecretsLogged(output);
    }

    @Test
    void timedOutBodyClosesTheConnectionWhileServerIsStillWaiting(CapturedOutput output) throws Exception {
        try (ServerSocket listener = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            listener.setSoTimeout(4_000);
            FutureTask<Boolean> peerObservedClose = new FutureTask<>(() -> {
                try (Socket client = listener.accept()) {
                    client.setSoTimeout(4_000);
                    var in = readRequestHeaders(client);
                    sendPartialResponse(client);
                    try {
                        // The fixture never finishes the response. The client's cancellation must end the read.
                        return in.read() == -1;
                    } catch (SocketException disconnected) {
                        return true; // The client may close with a TCP reset.
                    }
                }
            });
            Thread.startVirtualThread(peerObservedClose);
            DeepSeekDraftProvider provider = provider(API_KEY, loopbackUrl(listener), Duration.ofMillis(700));

            AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));
            assertThat(ex.code()).isEqualTo("AI_TIMEOUT");
            assertThat(peerObservedClose.get(5, TimeUnit.SECONDS)).isTrue();
        }
        assertNoSecretsLogged(output);
    }

    @Test
    void connectionResetDuringBodyMapsTo503WithoutRetryOrLeak(CapturedOutput output) throws Exception {
        try (ServerSocket listener = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            listener.setSoTimeout(4_000);
            FutureTask<Void> peerReset = new FutureTask<>(() -> {
                try (Socket client = listener.accept()) {
                    client.setSoTimeout(4_000);
                    readRequestHeaders(client);
                    sendPartialResponse(client);
                    client.setSoLinger(true, 0); // Abort the connection, not a clean end of response.
                }
                return null;
            });
            Thread.startVirtualThread(peerReset);
            DeepSeekDraftProvider provider = provider(API_KEY, loopbackUrl(listener), Duration.ofSeconds(2));

            AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));
            peerReset.get(5, TimeUnit.SECONDS);
            assertThat(ex.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
            assertThat(ex.code()).isEqualTo("AI_UNAVAILABLE");
            listener.setSoTimeout(250);
            assertThrows(SocketTimeoutException.class, () -> {
                try (Socket unexpected = listener.accept()) {
                    // A second connection would indicate a retry.
                }
            });
        }
        assertNoSecretsLogged(output);
    }

    @Test
    void unreachableLoopbackPortMapsTo503WithoutLeak(CapturedOutput output) throws IOException {
        int closedPort;
        try (ServerSocket socket = new ServerSocket(0, 1, InetAddress.getLoopbackAddress())) {
            closedPort = socket.getLocalPort();
        }

        DeepSeekDraftProvider provider = provider(API_KEY, "http://127.0.0.1:" + closedPort, Duration.ofSeconds(2));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));

        assertThat(ex.status()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE);
        assertThat(ex.code()).isEqualTo("AI_UNAVAILABLE");
        assertThat(ex.getMessage())
                .doesNotContain(API_KEY)
                .doesNotContain(PROMPT);
        assertThat(output.getAll())
                .doesNotContain("127.0.0.1")
                .doesNotContain("127.0.0.1:" + closedPort);
        assertNoSecretsLogged(output);
    }

    @ParameterizedTest(name = "{0}")
    @MethodSource("invalidEnvelopeCases")
    void invalidEnvelopeReturns502WithoutRetries(String caseName, String responseBody, CapturedOutput output)
            throws IOException {
        String contentType = responseBody.startsWith("<") ? "text/html" : "application/json";
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            sendResponse(exchange, 200, contentType, responseBody);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofSeconds(2));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));

        assertThat(ex.status()).isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat(ex.code()).isEqualTo("AI_INVALID_RESPONSE");
        assertThat(requestCount.get()).isEqualTo(1);
        assertThat(output.getAll())
                .doesNotContain("<html>oops</html>")
                .doesNotContain("I cannot assist with that.");
        assertNoSecretsLogged(output);
    }

    @Test
    void oversized200ResponseExceeding256KiBReturns502WithoutRetries(CapturedOutput output) throws IOException {
        String prefix = "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"content\":\"";
        String suffix = "\"}}]}";
        int paddingLength = (256 * 1024 + 1) - prefix.length() - suffix.length();
        String oversizedBody = prefix + "a".repeat(paddingLength) + suffix;
        assertThat(oversizedBody.getBytes(StandardCharsets.UTF_8)).hasSize(256 * 1024 + 1);

        CountDownLatch releaseHandler = new CountDownLatch(1);
        pendingLatches.add(releaseHandler);
        String baseUrl = startServer(exchange -> {
            requestCount.incrementAndGet();
            drainRequestBody(exchange);
            sendIncompleteResponse(exchange, 200, oversizedBody.getBytes(StandardCharsets.UTF_8), releaseHandler);
        });

        DeepSeekDraftProvider provider = provider(API_KEY, baseUrl, Duration.ofSeconds(2));
        AiException ex = assertThrows(AiException.class, () -> provider.generateDraftsJson(PROMPT));

        assertThat(ex.status()).isEqualTo(HttpStatus.BAD_GATEWAY);
        assertThat(ex.code()).isEqualTo("AI_INVALID_RESPONSE");
        assertThat(requestCount.get()).isEqualTo(1);
        assertThat(output.getAll()).contains("response_too_large");
        assertNoSecretsLogged(output);
    }

    static Stream<Arguments> invalidEnvelopeCases() {
        String validContent = OBJECT_MAPPER.writeValueAsString(
                "{\"drafts\":[{\"term\":\"茶\",\"pronunciation\":\"chá\",\"meaning\":\"tea\"}]}");
        return Stream.of(
                Arguments.of("finish_reason_length",
                        "{\"choices\":[{\"finish_reason\":\"length\",\"message\":{\"role\":\"assistant\",\"content\":" + validContent + "}}]}"),
                Arguments.of("finish_reason_content_filter",
                        "{\"choices\":[{\"finish_reason\":\"content_filter\",\"message\":{\"role\":\"assistant\",\"content\":" + validContent + "}}]}"),
                Arguments.of("missing_finish_reason",
                        "{\"choices\":[{\"message\":{\"role\":\"assistant\",\"content\":" + validContent + "}}]}"),
                Arguments.of("null_finish_reason",
                        "{\"choices\":[{\"finish_reason\":null,\"message\":{\"role\":\"assistant\",\"content\":" + validContent + "}}]}"),
                Arguments.of("non_string_finish_reason",
                        "{\"choices\":[{\"finish_reason\":123,\"message\":{\"role\":\"assistant\",\"content\":" + validContent + "}}]}"),
                Arguments.of("non_blank_refusal",
                        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"refusal\":\"I cannot assist with that.\",\"content\":" + validContent + "}}]}"),
                Arguments.of("non_string_refusal",
                        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"refusal\":{\"reason\":\"policy\"},\"content\":" + validContent + "}}]}"),
                Arguments.of("empty_choices_array",
                        "{\"choices\":[]}"),
                Arguments.of("missing_choices",
                        "{\"id\":\"chatcmpl-1\"}"),
                Arguments.of("non_json_200_body",
                        "<html>oops</html>"),
                Arguments.of("empty_200_body",
                        ""),
                Arguments.of("non_string_message_content_object",
                        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"content\":{\"drafts\":[]}}}]}"),
                Arguments.of("null_message_content",
                        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"content\":null}}]}"),
                Arguments.of("blank_message_content",
                        "{\"choices\":[{\"finish_reason\":\"stop\",\"message\":{\"role\":\"assistant\",\"content\":\"   \"}}]}")
        );
    }

    private String startServer(HttpHandler handler) throws IOException {
        server = HttpServer.create(new InetSocketAddress(InetAddress.getLoopbackAddress(), 0), 0);
        server.createContext("/chat/completions", handler);
        server.start();
        return "http://127.0.0.1:" + server.getAddress().getPort();
    }

    private static String loopbackUrl(ServerSocket listener) {
        return "http://127.0.0.1:" + listener.getLocalPort();
    }

    private static BufferedInputStream readRequestHeaders(Socket socket) throws IOException {
        var in = new BufferedInputStream(socket.getInputStream());
        var headers = new StringBuilder();
        while (true) {
            int next = in.read();
            if (next == -1 || headers.length() >= 8_192) {
                throw new IOException("Expected bounded HTTP request headers");
            }
            headers.append((char) next);
            if (headers.length() >= 4 && headers.substring(headers.length() - 4).equals("\r\n\r\n")) {
                break;
            }
        }
        // The string body converter sends the request with a Content-Length.
        int bodySize = headers.toString().lines()
                .filter(line -> line.toLowerCase(Locale.ROOT).startsWith("content-length:"))
                .mapToInt(line -> Integer.parseInt(line.substring(line.indexOf(':') + 1).strip()))
                .findFirst().orElseThrow(() -> new IOException("Expected a fixed-length request body"));
        if (in.readNBytes(bodySize).length != bodySize) {
            throw new IOException("Incomplete request body");
        }
        return in;
    }

    private static void sendPartialResponse(Socket client) throws IOException {
        OutputStream out = client.getOutputStream();
        out.write(("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 2\r\n\r\n{")
                .getBytes(StandardCharsets.US_ASCII));
        out.flush();
    }

    private static DeepSeekDraftProvider provider(String apiKey, String baseUrl, Duration readTimeout) {
        return new DeepSeekDraftProvider(properties(apiKey, baseUrl, readTimeout), OBJECT_MAPPER);
    }

    private static AiProperties properties(String apiKey, String baseUrl, Duration readTimeout) {
        DeepSeekProperties deepseek = new DeepSeekProperties(
                apiKey,
                baseUrl,
                "deepseek-flash",
                Duration.ofSeconds(2),
                readTimeout,
                2000);
        return new AiProperties(
                true,
                500,
                5,
                Duration.ofSeconds(60),
                deepseek,
                FakeProperties.defaults());
    }

    private static byte[] drainRequestBody(HttpExchange exchange) throws IOException {
        try (var in = exchange.getRequestBody()) {
            return in.readAllBytes();
        }
    }

    private static void sendIncompleteResponse(
            HttpExchange exchange, int status, byte[] bytes, CountDownLatch releaseHandler) {
        try (exchange) {
            exchange.getResponseHeaders().set(HttpHeaders.CONTENT_TYPE, "application/json");
            exchange.sendResponseHeaders(status, bytes.length + 1L);
            OutputStream out = exchange.getResponseBody();
            out.write(bytes);
            out.flush();
            releaseHandler.await(4, TimeUnit.SECONDS);
        } catch (IOException ignored) {
            // Early rejection can close the connection before the fixture finishes writing.
        } catch (InterruptedException interrupted) {
            Thread.currentThread().interrupt();
        }
    }

    private static void sendResponse(HttpExchange exchange, int status, String contentType, String body)
            throws IOException {
        byte[] bytes = body == null ? new byte[0] : body.getBytes(StandardCharsets.UTF_8);
        if (contentType != null) {
            exchange.getResponseHeaders().set(HttpHeaders.CONTENT_TYPE, contentType);
        }
        try {
            exchange.sendResponseHeaders(status, bytes.length == 0 ? 0 : bytes.length);
            try (OutputStream out = exchange.getResponseBody()) {
                if (bytes.length > 0) {
                    out.write(bytes);
                }
            }
        } catch (IOException ignored) {
            // Client may close early on oversized or timed-out responses.
        } finally {
            exchange.close();
        }
    }

    private static void assertNoSecretsLogged(CapturedOutput output) {
        assertThat(output.getAll())
                .doesNotContain(API_KEY)
                .doesNotContain(PROMPT)
                .doesNotContain("菜单")
                .doesNotContain("càidān")
                .doesNotContain(SECRET_ERROR_BODY)
                .doesNotContain(SECRET_KEY_ERROR_BODY);
    }
}
