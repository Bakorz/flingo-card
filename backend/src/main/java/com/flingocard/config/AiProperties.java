package com.flingocard.config;

import java.time.Duration;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "flingocard.ai")
public record AiProperties(
        boolean enabled,
        int maxPromptLength,
        int rateLimitRequests,
        Duration rateLimitWindow,
        DeepSeekProperties deepseek,
        FakeProperties fake) {

    public AiProperties {
        maxPromptLength = maxPromptLength > 0 ? maxPromptLength : 500;
        rateLimitRequests = rateLimitRequests > 0 ? rateLimitRequests : 5;
        rateLimitWindow = positiveDuration(rateLimitWindow, Duration.ofSeconds(60));
        deepseek = deepseek != null ? deepseek : DeepSeekProperties.defaults();
        fake = fake != null ? fake : FakeProperties.defaults();
    }

    private static Duration positiveDuration(Duration value, Duration fallback) {
        return value == null || value.isNegative() || value.isZero() ? fallback : value;
    }

    public record DeepSeekProperties(
            String apiKey,
            String baseUrl,
            String model,
            Duration connectTimeout,
            Duration readTimeout,
            int maxTokens) {

        public DeepSeekProperties {
            apiKey = apiKey == null || apiKey.isBlank() ? "" : apiKey.strip();
            baseUrl = normalizeBaseUrl(baseUrl);
            model = model == null || model.isBlank() ? "deepseek-flash" : model.strip();
            connectTimeout = positiveDuration(connectTimeout, Duration.ofSeconds(10));
            readTimeout = positiveDuration(readTimeout, Duration.ofSeconds(30));
            maxTokens = maxTokens > 0 ? maxTokens : 2000;
        }

        public static DeepSeekProperties defaults() {
            return new DeepSeekProperties("", "https://api.deepseek.com", "deepseek-flash",
                    Duration.ofSeconds(10), Duration.ofSeconds(30), 2000);
        }

        public boolean hasApiKey() {
            return !apiKey.isEmpty();
        }

        @Override
        public String toString() {
            return "DeepSeekProperties[apiKey=" + (hasApiKey() ? "[REDACTED]" : "[EMPTY]")
                    + ", baseUrl=" + baseUrl
                    + ", model=" + model
                    + ", connectTimeout=" + connectTimeout
                    + ", readTimeout=" + readTimeout
                    + ", maxTokens=" + maxTokens + "]";
        }

        private static String normalizeBaseUrl(String raw) {
            if (raw == null || raw.isBlank()) {
                return "https://api.deepseek.com";
            }
            String trimmed = raw.strip();
            while (trimmed.endsWith("/")) {
                trimmed = trimmed.substring(0, trimmed.length() - 1);
            }
            return trimmed.isEmpty() ? "https://api.deepseek.com" : trimmed;
        }
    }

    public record FakeProperties(Duration slowDelay) {
        public FakeProperties {
            slowDelay = slowDelay == null || slowDelay.isNegative() ? Duration.ofMillis(1500) : slowDelay;
        }

        public static FakeProperties defaults() {
            return new FakeProperties(Duration.ofMillis(1500));
        }
    }
}
