package com.flingocard;

import com.flingocard.config.AiProperties;
import com.flingocard.config.AiProperties.DeepSeekProperties;
import com.flingocard.config.AiProperties.FakeProperties;
import com.flingocard.dto.AiStatusResponse;
import com.flingocard.dto.DraftFlashcard;
import com.flingocard.dto.GenerateDraftsRequest;
import com.flingocard.dto.GenerateDraftsResponse;
import com.flingocard.service.AiException;
import com.flingocard.service.AiGenerationService;
import com.flingocard.service.DraftProvider;
import com.flingocard.service.DraftResponseParser;
import com.flingocard.service.FakeDraftProvider;
import jakarta.validation.Validation;
import jakarta.validation.ValidatorFactory;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.util.List;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.AfterAll;
import org.junit.jupiter.api.BeforeAll;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.http.HttpStatus;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.times;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;

class AiGenerationServiceTest {
    private static final String SINGLE_WATER_JSON =
            "{\"drafts\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}";

    private static ValidatorFactory validatorFactory;
    private static DraftResponseParser parser;

    @BeforeAll
    static void setUpParser() {
        validatorFactory = Validation.buildDefaultValidatorFactory();
        parser = new DraftResponseParser(validatorFactory.getValidator());
    }

    @AfterAll
    static void tearDownParser() {
        if (validatorFactory != null) {
            validatorFactory.close();
        }
    }

    @Test
    void disabledPropertyIgnoresConfiguredProviderForStatusAndGenerate() {
        DraftProvider provider = mock(DraftProvider.class);
        when(provider.isConfigured()).thenReturn(true);
        AiGenerationService service = service(props(false, 5, Duration.ofSeconds(60)), provider, fixedClock());

        assertThat(service.isEnabled()).isFalse();
        assertThat(service.status()).isEqualTo(AiStatusResponse.disabled());
        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("tea")),
                HttpStatus.SERVICE_UNAVAILABLE,
                "AI_UNAVAILABLE");

        verifyNoInteractions(provider);
    }

    @Test
    void unconfiguredProviderDisablesServiceWithoutConsumingRateLimitQuota() {
        AtomicBoolean configured = new AtomicBoolean(false);
        AtomicInteger calls = new AtomicInteger(0);
        DraftProvider provider = new DraftProvider() {
            @Override
            public boolean isConfigured() {
                return configured.get();
            }

            @Override
            public String generateDraftsJson(String prompt) {
                calls.incrementAndGet();
                return SINGLE_WATER_JSON;
            }
        };
        AiGenerationService service = service(props(true, 5, Duration.ofSeconds(60)), provider, fixedClock());

        assertThat(service.isEnabled()).isFalse();
        assertThat(service.status()).isEqualTo(AiStatusResponse.disabled());

        for (int i = 0; i < 5; i++) {
            assertAiException(
                    () -> service.generate(new GenerateDraftsRequest("water")),
                    HttpStatus.SERVICE_UNAVAILABLE,
                    "AI_UNAVAILABLE");
        }
        assertThat(calls.get()).isZero();

        configured.set(true);
        assertThat(service.isEnabled()).isTrue();
        for (int i = 0; i < 5; i++) {
            GenerateDraftsResponse response = service.generate(new GenerateDraftsRequest("water"));
            assertThat(response.drafts()).hasSize(1);
        }
        assertThat(calls.get()).isEqualTo(5);
    }

    @Test
    void enabledStatusReturnsProviderNoticeAndLimitWithoutCallingGenerate() {
        DraftProvider provider = mock(DraftProvider.class);
        when(provider.isConfigured()).thenReturn(true);
        AiGenerationService service = service(props(true, 5, Duration.ofSeconds(60)), provider, fixedClock());

        assertThat(service.isEnabled()).isTrue();
        assertThat(service.status()).isEqualTo(new AiStatusResponse(
                true,
                "DeepSeek",
                AiGenerationService.APPROVED_NOTICE,
                500));

        verify(provider, times(2)).isConfigured();
        verify(provider, never()).generateDraftsJson(anyString());
    }

    @Test
    void rollingRateLimitAllowsFivePerSixtySecondsAndEvictsAfterWindow() {
        MutableClock clock = fixedClock();
        AtomicInteger calls = new AtomicInteger(0);
        DraftProvider provider = configuredProvider(prompt -> {
            calls.incrementAndGet();
            return SINGLE_WATER_JSON;
        });
        AiGenerationService service = service(props(true, 5, Duration.ofSeconds(60)), provider, clock);

        for (int i = 0; i < 5; i++) {
            assertThat(service.generate(new GenerateDraftsRequest("water"))).isNotNull();
        }
        assertThat(calls.get()).isEqualTo(5);

        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("water")),
                HttpStatus.TOO_MANY_REQUESTS,
                "AI_RATE_LIMITED");
        assertThat(calls.get()).isEqualTo(5);

        clock.advance(Duration.ofSeconds(59));
        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("water")),
                HttpStatus.TOO_MANY_REQUESTS,
                "AI_RATE_LIMITED");
        assertThat(calls.get()).isEqualTo(5);

        clock.advance(Duration.ofSeconds(1));
        assertThat(service.generate(new GenerateDraftsRequest("water")).drafts()).hasSize(1);
        assertThat(calls.get()).isEqualTo(6);
    }

    @Test
    void rollingRateLimitSlidesByIndividualRequestTimestamp() {
        MutableClock clock = fixedClock();
        AtomicInteger calls = new AtomicInteger(0);
        DraftProvider provider = configuredProvider(prompt -> {
            calls.incrementAndGet();
            return SINGLE_WATER_JSON;
        });
        AiGenerationService service = service(props(true, 5, Duration.ofSeconds(60)), provider, clock);

        service.generate(new GenerateDraftsRequest("one"));
        clock.advance(Duration.ofSeconds(10));
        for (int i = 0; i < 4; i++) {
            service.generate(new GenerateDraftsRequest("batch"));
        }
        assertThat(calls.get()).isEqualTo(5);

        clock.advance(Duration.ofSeconds(50)); // t = 60s: only the t=0s slot has expired
        assertThat(service.generate(new GenerateDraftsRequest("sixth")).drafts()).hasSize(1);
        assertThat(calls.get()).isEqualTo(6);

        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("seventh")),
                HttpStatus.TOO_MANY_REQUESTS,
                "AI_RATE_LIMITED");
        assertThat(calls.get()).isEqualTo(6);

        clock.advance(Duration.ofSeconds(10)); // t = 70s: the t=10s slots have expired
        assertThat(service.generate(new GenerateDraftsRequest("eighth")).drafts()).hasSize(1);
        assertThat(calls.get()).isEqualTo(7);
    }

    @Test
    void concurrentInFlightLimitRejectsSecondCallerWithoutConsumingRateLimitSlot() throws Exception {
        CountDownLatch entered = new CountDownLatch(1);
        CountDownLatch release = new CountDownLatch(1);
        AtomicInteger calls = new AtomicInteger(0);
        AtomicBoolean blockNext = new AtomicBoolean(true);

        DraftProvider provider = configuredProvider(prompt -> {
            calls.incrementAndGet();
            if (blockNext.compareAndSet(true, false)) {
                entered.countDown();
                try {
                    if (!release.await(5, TimeUnit.SECONDS)) {
                        throw new AssertionError("Timed out waiting for provider release");
                    }
                } catch (InterruptedException interrupted) {
                    Thread.currentThread().interrupt();
                    throw new AssertionError("Interrupted while waiting for provider release", interrupted);
                }
            }
            return SINGLE_WATER_JSON;
        });

        AiGenerationService service = service(props(true, 5, Duration.ofSeconds(60)), provider, fixedClock());

        ExecutorService executor = Executors.newSingleThreadExecutor();
        try {
            Future<GenerateDraftsResponse> firstCall = executor.submit(
                    () -> service.generate(new GenerateDraftsRequest("tea")));

            assertThat(entered.await(5, TimeUnit.SECONDS)).isTrue();

            assertAiException(
                    () -> service.generate(new GenerateDraftsRequest("water")),
                    HttpStatus.TOO_MANY_REQUESTS,
                    "AI_RATE_LIMITED");
            assertThat(calls.get()).isEqualTo(1);

            release.countDown();
            assertThat(firstCall.get(5, TimeUnit.SECONDS).drafts()).hasSize(1);

            // Call #1 consumed 1 of 5 slots; call #2 was rejected before consuming a slot,
            // so 4 subsequent calls (5 total in window) still succeed before rate limiting kicks in.
            for (int i = 0; i < 4; i++) {
                assertThat(service.generate(new GenerateDraftsRequest("next-" + i)).drafts()).hasSize(1);
            }
            assertThat(calls.get()).isEqualTo(5);

            assertAiException(
                    () -> service.generate(new GenerateDraftsRequest("overflow")),
                    HttpStatus.TOO_MANY_REQUESTS,
                    "AI_RATE_LIMITED");
            assertThat(calls.get()).isEqualTo(5);
        } finally {
            release.countDown();
            executor.shutdownNow();
        }
    }

    @Test
    void inFlightLockIsReleasedWhenProviderOrParserFails() {
        AtomicInteger attempt = new AtomicInteger(0);
        DraftProvider provider = configuredProvider(prompt -> switch (attempt.getAndIncrement()) {
            case 0 -> throw new IllegalStateException("unexpected failure");
            case 1 -> throw AiException.timeout();
            case 2 -> "{not json";
            default -> SINGLE_WATER_JSON;
        });
        AiGenerationService service = service(props(true, 10, Duration.ofSeconds(60)), provider, fixedClock());

        assertThatThrownBy(() -> service.generate(new GenerateDraftsRequest("one")))
                .isInstanceOf(IllegalStateException.class)
                .hasMessage("unexpected failure");

        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("two")),
                HttpStatus.GATEWAY_TIMEOUT,
                "AI_TIMEOUT");

        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("three")),
                HttpStatus.BAD_GATEWAY,
                "AI_INVALID_RESPONSE");

        GenerateDraftsResponse recovered = service.generate(new GenerateDraftsRequest("four"));
        assertThat(recovered.drafts()).containsExactly(new DraftFlashcard(
                "水", "shuǐ", "water", null, null, null, null));
    }

    @Test
    void fakeDraftProviderValidFixturesParseCleanlyThroughService() {
        AiProperties properties = props(true, 100, Duration.ofSeconds(60), Duration.ofMillis(30));
        FakeDraftProvider provider = new FakeDraftProvider(properties);
        AiGenerationService service = service(properties, provider, fixedClock());

        assertThat(provider.isConfigured()).isTrue();
        assertThat(service.status().enabled()).isTrue();

        List<DraftFlashcard> expectedLunch = List.of(
                new DraftFlashcard(
                        "菜单",
                        "càidān",
                        "menu",
                        "请给我菜单。",
                        "Qǐng gěi wǒ càidān.",
                        "Please give me the menu.",
                        null),
                new DraftFlashcard("茶", "chá", "tea", null, null, null, null),
                new DraftFlashcard(
                        "米饭",
                        "mǐfàn",
                        "cooked rice",
                        "我要一碗米饭。",
                        "Wǒ yào yī wǎn mǐfàn.",
                        "I would like a bowl of cooked rice.",
                        "Common staple food in China."));

        assertThat(service.generate(new GenerateDraftsRequest("Give me five beginner words for ordering lunch.")).drafts())
                .isEqualTo(expectedLunch);
        assertThat(service.generate(new GenerateDraftsRequest("ordering lunch")).drafts())
                .isEqualTo(expectedLunch);
        assertThat(service.generate(new GenerateDraftsRequest("slow")).drafts())
                .isEqualTo(expectedLunch);

        assertThat(service.generate(new GenerateDraftsRequest("学习")).drafts())
                .containsExactly(new DraftFlashcard(
                        "学习",
                        "xuéxí",
                        "to study",
                        "我每天学习中文。",
                        "Wǒ měitiān xuéxí Zhōngwén.",
                        "I study Chinese every day.",
                        "Also means 'to learn.'"));

        assertThat(service.generate(new GenerateDraftsRequest("mixed")).drafts())
                .containsExactly(
                        new DraftFlashcard(
                                "绿",
                                "lǜ",
                                "green",
                                "春天树叶是绿的。",
                                "Chūntiān shùyè shì lǜ de.",
                                "In spring, the tree leaves are green.",
                                "Requires the umlaut over u (ǜ)."),
                        new DraftFlashcard("水", "shuǐ", "water", null, null, null, null),
                        new DraftFlashcard("面条", "miàntiáo", "noodles", null, null, null, null));

        List<DraftFlashcard> fiveCards = service.generate(new GenerateDraftsRequest("five-card")).drafts();
        assertThat(fiveCards).hasSize(5);
        assertThat(fiveCards).extracting(DraftFlashcard::term)
                .containsExactly("你好", "谢谢", "再见", "请", "对不起");

        assertThat(service.generate(new GenerateDraftsRequest("markup")).drafts())
                .containsExactly(new DraftFlashcard(
                        "词",
                        "cí",
                        "<script>alert(1)</script> word",
                        null,
                        null,
                        null,
                        "Plain <b>text</b> <em>only</em>."));
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "malformed",
            "missing-pinyin",
            "extra-field",
            "zero-drafts",
            "six-drafts",
            "truncated",
            "refusal"
    })
    void fakeDraftProviderInvalidResponseFixturesReturnBadGateway(String prompt) {
        AiProperties properties = props(true, 100, Duration.ofSeconds(60));
        AiGenerationService service = service(properties, new FakeDraftProvider(properties), fixedClock());

        assertAiException(
                () -> service.generate(new GenerateDraftsRequest(prompt)),
                HttpStatus.BAD_GATEWAY,
                "AI_INVALID_RESPONSE");
    }

    @Test
    void fakeDraftProviderTransportFailureFixturesMapToExpectedAiExceptions() {
        AiProperties properties = props(true, 100, Duration.ofSeconds(60));
        AiGenerationService service = service(properties, new FakeDraftProvider(properties), fixedClock());

        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("timeout")),
                HttpStatus.GATEWAY_TIMEOUT,
                "AI_TIMEOUT");
        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("rate-limit")),
                HttpStatus.TOO_MANY_REQUESTS,
                "AI_RATE_LIMITED");
        assertAiException(
                () -> service.generate(new GenerateDraftsRequest("outage")),
                HttpStatus.SERVICE_UNAVAILABLE,
                "AI_UNAVAILABLE");
    }

    private static AiGenerationService service(AiProperties properties, DraftProvider provider, Clock clock) {
        return new AiGenerationService(properties, provider, parser, clock);
    }

    private static AiProperties props(boolean enabled, int rateLimitRequests, Duration rateLimitWindow) {
        return props(enabled, rateLimitRequests, rateLimitWindow, Duration.ZERO);
    }

    private static AiProperties props(
            boolean enabled, int rateLimitRequests, Duration rateLimitWindow, Duration slowDelay) {
        return new AiProperties(
                enabled,
                500,
                rateLimitRequests,
                rateLimitWindow,
                DeepSeekProperties.defaults(),
                new FakeProperties(slowDelay));
    }

    private static DraftProvider configuredProvider(java.util.function.Function<String, String> generator) {
        return new DraftProvider() {
            @Override
            public boolean isConfigured() {
                return true;
            }

            @Override
            public String generateDraftsJson(String prompt) {
                return generator.apply(prompt);
            }
        };
    }

    private static MutableClock fixedClock() {
        return new MutableClock(Instant.parse("2026-01-01T00:00:00Z"), ZoneOffset.UTC);
    }

    private static void assertAiException(
            org.assertj.core.api.ThrowableAssert.ThrowingCallable action,
            HttpStatus expectedStatus,
            String expectedCode) {
        assertThatThrownBy(action)
                .isInstanceOf(AiException.class)
                .satisfies(ex -> {
                    AiException ai = (AiException) ex;
                    assertThat(ai.status()).isEqualTo(expectedStatus);
                    assertThat(ai.code()).isEqualTo(expectedCode);
                    assertThat(ai.getMessage()).isNotBlank();
                });
    }

    private static final class MutableClock extends Clock {
        private Instant instant;
        private final ZoneId zone;

        private MutableClock(Instant initial, ZoneId zone) {
            this.instant = initial;
            this.zone = zone;
        }

        @Override
        public ZoneId getZone() {
            return zone;
        }

        @Override
        public Clock withZone(ZoneId targetZone) {
            return new MutableClock(instant, targetZone);
        }

        @Override
        public Instant instant() {
            return instant;
        }

        void advance(Duration delta) {
            instant = instant.plus(delta);
        }
    }
}
