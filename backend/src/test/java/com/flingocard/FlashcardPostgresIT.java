package com.flingocard;

import java.net.URI;
import java.net.URLEncoder;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.test.web.server.LocalServerPort;
import org.springframework.jdbc.core.JdbcTemplate;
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
class FlashcardPostgresIT {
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
    void flywayOwnsTheSchemaAndTheRuntimeOnlyHasApplicationPrivileges() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("flingocard_it");
        assertThat(jdbc.queryForObject("select current_user", String.class)).isEqualTo("flingocard_app");
        List<String> allTables = List.of(
                "categories",
                "decks",
                "flashcard_categories",
                "flashcards",
                "flyway_schema_history",
                "folders");
        assertThat(jdbc.queryForList("""
                select tableowner from pg_tables where schemaname = 'public' order by tablename
                """, String.class)).hasSize(allTables.size()).containsOnly("flingocard_migrator");
        assertThat(jdbc.queryForList("""
                select tablename from pg_tables where schemaname = 'public' order by tablename
                """, String.class)).containsExactlyElementsOf(allTables);
        assertThat(jdbc.queryForObject("select has_schema_privilege('public', 'CREATE')", Boolean.class)).isFalse();
        assertThat(jdbc.queryForObject("""
                select has_table_privilege('public.flyway_schema_history', 'SELECT,INSERT,UPDATE,DELETE')
                """, Boolean.class)).isFalse();
        for (String appTable : List.of("categories", "decks", "flashcard_categories", "flashcards", "folders")) {
            for (String privilege : List.of("SELECT", "INSERT", "UPDATE", "DELETE")) {
                assertThat(jdbc.queryForObject(
                        "select has_table_privilege(?, ?)",
                        Boolean.class,
                        "public." + appTable,
                        privilege))
                        .as("runtime privilege %s on %s", privilege, appTable)
                        .isTrue();
            }
        }
    }

    @Test
    void realHttpCookieHeaderAndUnicodeSurviveSeparateDatabaseTransactions() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var bootstrap = client.send(request("/api/csrf").GET().build(), HttpResponse.BodyHandlers.ofString());
            assertThat(bootstrap.statusCode()).isEqualTo(200);
            var csrf = json.readTree(bootstrap.body());
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            assertThat(csrf.get("headerName").asString()).isEqualTo("X-XSRF-TOKEN");
            assertThat(bootstrap.headers().allValues("set-cookie")).singleElement().asString()
                    .startsWith(cookie + ";").contains("SameSite=Lax").doesNotContain("HttpOnly");

            assertEmptyCollection(list(client));
            var study = create(client, cookie, csrf, Map.of(
                    "term", " 学习 ", "pronunciation", " xuéxí ", "meaning", "to study",
                    "exampleSentence", " 我每天学习中文。 ", "exampleSentencePinyin", " Wǒ měitiān xuéxí Zhōngwén. ",
                    "sentenceTranslation", " I study Chinese every day. ",
                    "notes", "  "));
            var green = create(client, cookie, csrf, Map.of("term", "绿", "pronunciation", "lǜ", "meaning", "green"));
            assertThat(study.get("term").asString()).isEqualTo("学习");
            assertThat(study.get("pronunciation").asString()).isEqualTo("xuéxí");
            assertThat(study.get("exampleSentence").asString()).isEqualTo("我每天学习中文。");
            assertThat(study.get("exampleSentencePinyin").asString()).isEqualTo("Wǒ měitiān xuéxí Zhōngwén.");
            assertThat(green.get("exampleSentencePinyin").isNull()).isTrue();
            assertThat(study.get("sentenceTranslation").asString()).isEqualTo("I study Chinese every day.");
            assertThat(study.get("notes").isNull()).isTrue();
            assertThat(study.get("languageCode").asString()).isEqualTo("zh-Hans");
            assertThat(Instant.parse(study.get("createdAt").asString())).isEqualTo(Instant.parse(study.get("updatedAt").asString()));
            assertThat(green.get("pronunciation").asString()).isEqualTo("lǜ");

            var collection = list(client);
            assertThat(collection.get("total").asInt()).isEqualTo(2);
            assertThat(collection.get("items").get(0)).isEqualTo(green);
            assertThat(collection.get("items").get(1)).isEqualTo(study);
            assertThat(list(client)).isEqualTo(collection);

            // Force equal timestamps to exercise the ID tie-breaker on a real query.
            jdbc.update("update flashcards set created_at = timestamptz '2026-01-01 00:00:00Z'");
            assertThat(list(client).get("items").get(0).get("id")).isEqualTo(green.get("id"));
        }
    }

    @Test
    void detailAndReplacementPreserveIdentityAndOrderAndPersistClearedPinyin() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            var study = create(client, cookie, csrf, Map.of(
                    "term", "学习", "pronunciation", "xuéxí", "meaning", "to study",
                    "exampleSentence", "我每天学习中文。", "exampleSentencePinyin", "Wǒ měitiān xuéxí Zhōngwén.",
                    "sentenceTranslation", "I study Chinese every day.", "notes", "Remove this note"));
            var green = create(client, cookie, csrf, Map.of("term", "绿", "pronunciation", "lǜ", "meaning", "green"));
            String path = "/api/flashcards/" + study.get("id").asLong();
            assertThat(get(client, path)).isEqualTo(study);

            var response = send(client, write(path, cookie, csrf).PUT(HttpRequest.BodyPublishers.ofString("""
                    {"term":" 温习 ","pronunciation":" wēnxí ","meaning":" to review ",
                     "exampleSentence":" 我每天学习中文。 ","exampleSentencePinyin":"　 ",
                     "sentenceTranslation":" I study Chinese every day. "}
                    """)).build());
            assertThat(response.statusCode()).isEqualTo(200);
            var saved = json.readTree(response.body());
            assertThat(saved.get("id")).isEqualTo(study.get("id"));
            assertThat(saved.get("languageCode")).isEqualTo(study.get("languageCode"));
            assertThat(saved.get("createdAt")).isEqualTo(study.get("createdAt"));
            assertThat(Instant.parse(saved.get("updatedAt").asString()))
                    .isAfter(Instant.parse(study.get("updatedAt").asString()));
            assertThat(saved.get("term").asString()).isEqualTo("温习");
            assertThat(saved.get("pronunciation").asString()).isEqualTo("wēnxí");
            assertThat(saved.get("meaning").asString()).isEqualTo("to review");
            assertThat(saved.get("exampleSentence")).isEqualTo(study.get("exampleSentence"));
            assertThat(saved.get("sentenceTranslation")).isEqualTo(study.get("sentenceTranslation"));
            assertThat(saved.get("exampleSentencePinyin").isNull()).isTrue();
            assertThat(saved.get("notes").isNull()).isTrue();
            assertThat(get(client, path)).isEqualTo(saved);
            var collection = list(client);
            assertThat(collection.get("total").asInt()).isEqualTo(2);
            assertThat(collection.get("items").get(0)).isEqualTo(green);
            assertThat(collection.get("items").get(1)).isEqualTo(saved);
        }
    }

    @Test
    void deleteRemovesOnlyTheSelectedRowAndMissingIdsNeverCreateACard() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            var study = create(client, cookie, csrf, Map.of("term", "学习", "pronunciation", "xuéxí", "meaning", "to study"));
            var green = create(client, cookie, csrf, Map.of("term", "绿", "pronunciation", "lǜ", "meaning", "green"));
            String deletedPath = "/api/flashcards/" + study.get("id").asLong();
            assertDeleted(send(client, write(deletedPath, cookie, csrf).DELETE().build()));
            assertMissing(send(client, request(deletedPath).GET().build()));
            assertMissing(send(client, write(deletedPath, cookie, csrf).PUT(HttpRequest.BodyPublishers.ofString("""
                    {"term":"学习","pronunciation":"xuéxí","meaning":"to study"}
                    """)).build()));
            assertMissing(send(client, write(deletedPath, cookie, csrf).DELETE().build()));
            var collection = list(client);
            assertThat(collection.get("total").asInt()).isEqualTo(1);
            assertThat(collection.get("items").get(0)).isEqualTo(green);
            String lastPath = "/api/flashcards/" + green.get("id").asLong();
            assertDeleted(send(client, write(lastPath, cookie, csrf).DELETE().build()));
            assertEmptyCollection(list(client));
        }
    }

    @Test
    void searchFoldsOnlyComparisonCopiesAndReturnsLiteralMatchesInNewestFirstOrder() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            var study = create(client, cookie, csrf, Map.of(
                    "term", "学习", "pronunciation", "xuéxí", "meaning", "To  Study",
                    "exampleSentence", "学字", "exampleSentencePinyin", "lǜ optional", "sentenceTranslation", "translation only",
                    "notes", "notes only"));
            var green = create(client, cookie, csrf, Map.of("term", "绿", "pronunciation", "lǜ", "meaning", "green"));
            var review = create(client, cookie, csrf, Map.of(
                    "term", "温习", "pronunciation", "wēnxí", "meaning", "study 50%_"));

            var collection = list(client);
            assertThat(collection.get("total").asInt()).isEqualTo(3);
            assertThat(collection.get("items")).containsExactly(review, green, study);
            assertThat(search(client, "")).isEqualTo(collection);
            assertThat(search(client, "　 \t")).isEqualTo(collection);

            assertSearch(client, "学", study);
            assertSearch(client, "　 XUEXI 　", study);
            assertSearch(client, "xue\u0301xi\u0301", study);
            assertSearch(client, "STUDY", review, study);
            assertSearch(client, "to  study", study);
            assertSearch(client, "to study");
            assertSearch(client, "lu", green);
            assertSearch(client, "lv");
            assertSearch(client, "%", review);
            assertSearch(client, "_", review);
            assertSearch(client, "%_", review);
            assertSearch(client, "学习 xuéxí");
            assertSearch(client, "学字");
            assertSearch(client, "lu optional");
            assertSearch(client, "translation only");
            assertSearch(client, "notes only");
            assertSearch(client, "nonexistent");
            assertSearch(client, "\u0300");

            assertThat(list(client)).isEqualTo(collection);
            assertThat(jdbc.queryForObject("select pronunciation from flashcards where id = ?", String.class,
                    green.get("id").asLong())).isEqualTo("lǜ");
            assertThat(jdbc.queryForObject("select pronunciation from flashcards where id = ?", String.class,
                    study.get("id").asLong())).isEqualTo("xuéxí");
            assertThat(jdbc.queryForObject("select meaning from flashcards where id = ?", String.class,
                    study.get("id").asLong())).isEqualTo("To  Study");
        }
    }

    @Test
    void aiEndpointsStaySafelyDisabledWithoutConfigurationAndNeverTouchDatabase() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var status = send(client, request("/api/ai/status").GET().build());
            assertThat(status.statusCode()).isEqualTo(200);
            assertThat(status.headers().allValues("cache-control")).singleElement().asString().contains("no-store");
            assertThat(json.readTree(status.body())).isEqualTo(json.readTree("{\"enabled\":false}"));

            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            var generate = send(client, write("/api/ai/generate", cookie, csrf)
                    .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("prompt", "ordering lunch"))))
                    .build());
            assertThat(generate.statusCode()).isEqualTo(503);
            assertThat(generate.headers().allValues("cache-control")).singleElement().asString().contains("no-store");
            var error = json.readTree(generate.body());
            assertThat(error.get("code").asString()).isEqualTo("AI_UNAVAILABLE");
            assertThat(error.get("fieldErrors")).isEqualTo(json.readTree("{}"));
            assertThat(error.get("message").asString()).isNotBlank()
                    .doesNotContainIgnoringCase("database", "key", "401");

            assertThat(jdbc.queryForObject("select count(*) from flashcards", Long.class)).isZero();
            assertEmptyCollection(list(client));
        }
    }

    private void assertEmptyCollection(JsonNode collection) throws Exception {
        assertThat(collection).isEqualTo(json.readTree("""
                {"items":[],"total":0,"cardSetVersion":"e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"}
                """));
    }

    private void assertSearch(HttpClient client, String query, JsonNode... matches) throws Exception {
        var result = search(client, query);
        assertThat(result.get("total").asInt()).as("total for query <%s>", query).isEqualTo(3);
        assertThat(result.get("items")).as("items for query <%s>", query).containsExactly(matches);
    }

    private JsonNode search(HttpClient client, String query) throws Exception {
        return get(client, "/api/flashcards?q=" + URLEncoder.encode(query, StandardCharsets.UTF_8));
    }

    private void assertDeleted(HttpResponse<String> response) {
        assertThat(response.statusCode()).isEqualTo(204);
        assertThat(response.body()).isEmpty();
    }

    private void assertMissing(HttpResponse<String> response) {
        assertThat(response.statusCode()).isEqualTo(404);
        assertThat(json.readTree(response.body())).isEqualTo(json.readTree("""
                {"code":"NOT_FOUND","message":"The requested resource was not found.","fieldErrors":{}}
                """));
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
