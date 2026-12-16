package com.flingocard;

import com.flingocard.service.AiGenerationService;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.system.CapturedOutput;
import org.springframework.boot.test.system.OutputCaptureExtension;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.test.context.ActiveProfiles;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;

@Testcontainers
@SpringBootTest(webEnvironment = SpringBootTest.WebEnvironment.RANDOM_PORT)
@ActiveProfiles("fake-ai")
@ExtendWith(OutputCaptureExtension.class)
class AiPostgresIT {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17")
            .withDatabaseName("flingocard_it")
            .withInitScript("postgres-roles.sql");

    // Both connections override any development settings inherited from the shell.
    @DynamicPropertySource
    static void containerConnections(DynamicPropertyRegistry properties) {
        properties.add("spring.datasource.url", POSTGRES::getJdbcUrl);
        properties.add("spring.datasource.username", () -> "flingocard_app");
        properties.add("spring.datasource.password", () -> "temporary-runtime");
        properties.add("spring.flyway.url", POSTGRES::getJdbcUrl);
        properties.add("spring.flyway.user", () -> "flingocard_migrator");
        properties.add("spring.flyway.password", () -> "temporary-migrator");
    }

    @LocalServerPort int port;
    @Autowired JdbcTemplate jdbc;
    @Autowired ObjectMapper json;

    @BeforeEach
    void resetCards() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("flingocard_it");
        jdbc.update("delete from flashcards");
    }

    @Test
    void fakeAiGeneratesDraftsWithoutPersistingOrLoggingPrompts(CapturedOutput output) throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            var water = create(client, cookie, csrf, Map.of(
                    "term", "水", "pronunciation", "shuǐ", "meaning", "water"));
            var initialRows = loadFlashcardRows();
            assertThat(initialRows).hasSize(1);
            assertThat(initialRows.get(0)).containsEntry("term", "水")
                    .containsEntry("pronunciation", "shuǐ")
                    .containsEntry("meaning", "water");
            var initialCollection = list(client);
            assertThat(initialCollection.get("total").asInt()).isEqualTo(1);
            assertThat(initialCollection.get("items")).containsExactly(water);

            // 1. Status endpoint reports enabled fake-ai details and no-store cache headers.
            var statusResponse = send(client, request("/api/ai/status").GET().build());
            assertThat(statusResponse.statusCode()).isEqualTo(200);
            assertNoStore(statusResponse);
            var status = json.readTree(statusResponse.body());
            assertThat(status.get("enabled").asBoolean()).isTrue();
            assertThat(status.get("provider").asString()).isEqualTo("DeepSeek");
            assertThat(status.get("notice").asString()).isEqualTo(AiGenerationService.APPROVED_NOTICE);
            assertThat(status.get("maxPromptLength").asInt()).isEqualTo(500);

            // 2. Requests without CSRF fail with 403 and do not consume rate-limit quota.
            var missingCsrf = send(client, request("/api/ai/generate")
                    .header("Content-Type", "application/json")
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("prompt", "ordering lunch"))))
                    .build());
            assertAiError(missingCsrf, 403, "CSRF_INVALID");

            // 3. Invalid prompts fail with 400 validation errors and do not consume rate-limit quota.
            assertValidationPromptError(client, cookie, csrf, "   \u3000 ");
            assertValidationPromptError(client, cookie, csrf, "a".repeat(501));

            // 4. Three valid provider calls stay inside the real 5-per-60s rate limit.
            var lunchDrafts = postGenerateSuccess(client, cookie, csrf,
                    "Give me five beginner words for ordering lunch.");
            assertThat(lunchDrafts).hasSize(3);
            assertDraftText(lunchDrafts.get(0), "菜单", "càidān", "menu");
            assertThat(lunchDrafts.get(0).get("exampleSentence").asString()).isEqualTo("请给我菜单。");
            assertThat(lunchDrafts.get(0).get("exampleSentencePinyin").asString()).isEqualTo("Qǐng gěi wǒ càidān.");
            assertThat(lunchDrafts.get(0).get("sentenceTranslation").asString()).isEqualTo("Please give me the menu.");
            assertThat(lunchDrafts.get(0).get("notes").isNull()).isTrue();

            assertDraftText(lunchDrafts.get(1), "茶", "chá", "tea");
            assertOptionalFieldsNull(lunchDrafts.get(1));

            assertDraftText(lunchDrafts.get(2), "米饭", "mǐfàn", "cooked rice");
            assertThat(lunchDrafts.get(2).get("exampleSentence").asString()).isEqualTo("我要一碗米饭。");

            var studyDrafts = postGenerateSuccess(client, cookie, csrf, "学习");
            assertThat(studyDrafts).hasSize(1);
            assertThat(studyDrafts.get(0).get("term").asString()).isEqualTo("学习");
            assertThat(studyDrafts.get(0).get("pronunciation").asString()).isEqualTo("xuéxí");

            var fiveDrafts = postGenerateSuccess(client, cookie, csrf, "five-card");
            assertThat(fiveDrafts).hasSize(5);

            // 5. Provider failure paths (total provider-bound calls = 5 <= 5 quota).
            assertAiError(postGenerate(client, cookie, csrf, "malformed"), 502, "AI_INVALID_RESPONSE");
            assertAiError(postGenerate(client, cookie, csrf, "outage"), 503, "AI_UNAVAILABLE");

            // 6. Database and collection remain untouched with only the single seeded card.
            assertThat(list(client)).isEqualTo(initialCollection);
            assertThat(jdbc.queryForObject("select count(*) from flashcards", Long.class)).isEqualTo(1L);
            assertThat(loadFlashcardRows()).isEqualTo(initialRows);

            // 7. Logs never capture submitted prompts or generated draft terms/pinyin.
            assertThat(output.getAll()).doesNotContain(
                    "Give me five beginner words for ordering lunch.",
                    "five-card",
                    "càidān",
                    "mǐfàn",
                    "xuéxí",
                    "菜单",
                    "米饭");
        }
    }

    private JsonNode postGenerateSuccess(HttpClient client, String cookie, JsonNode csrf, String prompt) throws Exception {
        var response = postGenerate(client, cookie, csrf, prompt);
        assertThat(response.statusCode()).isEqualTo(200);
        assertNoStore(response);
        var drafts = json.readTree(response.body()).get("drafts");
        assertThat(drafts.isArray()).isTrue();
        for (JsonNode draft : drafts) {
            assertThat(draft.propertyNames()).doesNotContain("id", "languageCode", "createdAt", "updatedAt");
        }
        return drafts;
    }

    private void assertValidationPromptError(HttpClient client, String cookie, JsonNode csrf, String prompt) throws Exception {
        var response = postGenerate(client, cookie, csrf, prompt);
        assertThat(response.statusCode()).isEqualTo(400);
        assertNoStore(response);
        var error = json.readTree(response.body());
        assertThat(error.get("code").asString()).isEqualTo("VALIDATION_ERROR");
        assertThat(error.get("fieldErrors").get("prompt").asString()).isNotBlank();
    }

    private void assertAiError(HttpResponse<String> response, int expectedStatus, String expectedCode) {
        assertThat(response.statusCode()).isEqualTo(expectedStatus);
        assertNoStore(response);
        var error = json.readTree(response.body());
        assertThat(error.get("code").asString()).isEqualTo(expectedCode);
        assertThat(error.get("message").asString()).isNotBlank();
        assertThat(error.get("fieldErrors")).isEqualTo(json.readTree("{}"));
    }

    private static void assertDraftText(JsonNode draft, String term, String pronunciation, String meaning) {
        assertThat(draft.get("term").asString()).isEqualTo(term);
        assertThat(draft.get("pronunciation").asString()).isEqualTo(pronunciation);
        assertThat(draft.get("meaning").asString()).isEqualTo(meaning);
    }

    private static void assertOptionalFieldsNull(JsonNode draft) {
        assertThat(draft.get("exampleSentence").isNull()).isTrue();
        assertThat(draft.get("exampleSentencePinyin").isNull()).isTrue();
        assertThat(draft.get("sentenceTranslation").isNull()).isTrue();
        assertThat(draft.get("notes").isNull()).isTrue();
    }

    private static void assertNoStore(HttpResponse<?> response) {
        assertThat(response.headers().allValues("cache-control")).singleElement().asString().contains("no-store");
    }

    private HttpResponse<String> postGenerate(HttpClient client, String cookie, JsonNode csrf, String prompt) throws Exception {
        return send(client, write("/api/ai/generate", cookie, csrf)
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("prompt", prompt))))
                .build());
    }

    private List<Map<String, Object>> loadFlashcardRows() {
        return jdbc.queryForList("""
                select id, term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                       sentence_translation, notes, language_code, created_at, updated_at
                from flashcards
                """);
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
    }

    private JsonNode list(HttpClient client) throws Exception {
        return get(client, "/api/flashcards");
    }

    private JsonNode csrf(HttpClient client) throws Exception {
        return get(client, "/api/csrf");
    }

    private HttpResponse<String> send(HttpClient client, HttpRequest request) throws Exception {
        return client.send(request, HttpResponse.BodyHandlers.ofString());
    }

    private JsonNode get(HttpClient client, String path) throws Exception {
        var response = send(client, request(path).GET().build());
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body());
    }

    private HttpRequest.Builder write(String path, String cookie, JsonNode csrf) {
        return request(path).header("Cookie", cookie)
                .header(csrf.get("headerName").asString(), csrf.get("token").asString())
                .header("Content-Type", "application/json");
    }

    private JsonNode create(HttpClient client, String cookie, JsonNode csrf, Map<String, String> fields) throws Exception {
        var post = write("/api/flashcards", cookie, csrf)
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(fields))).build();
        var response = send(client, post);
        assertThat(response.statusCode()).isEqualTo(201);
        var created = json.readTree(response.body());
        assertThat(response.headers().firstValue("location")).contains("/api/flashcards/" + created.get("id").asLong());
        return created;
    }
}
