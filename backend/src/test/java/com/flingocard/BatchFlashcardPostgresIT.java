package com.flingocard;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.time.Instant;
import java.util.Collections;
import java.util.LinkedHashMap;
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
class BatchFlashcardPostgresIT {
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
    void batchCreateSavesEditedSelectionOnceAlongsideExistingCards() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            var water = create(client, cookie, csrf, Map.of(
                    "term", "水", "pronunciation", "shuǐ", "meaning", "water"));
            Map<String, Object> waterRow = loadCardRow(water.get("id").asLong());

            assertValidationError(postBatch(client, cookie, csrf, List.of()), "items");
            assertValidationError(postBatch(client, cookie, csrf, Collections.nCopies(
                    6, cardPayload("茶", "chá", "tea"))), "items");
            assertValidationError(postBatch(client, cookie, csrf, List.of(
                    cardPayload("菜单", "càidān", "menu"),
                    cardPayload("茶", "  \t\u3000 ", "tea"))), "items[1].pronunciation");

            assertThat(jdbc.queryForObject("select count(*) from flashcards", Long.class)).isEqualTo(1L);
            assertThat(list(client).get("items")).containsExactly(water);

            var batchResponse = postBatch(client, cookie, csrf, List.of(
                    cardPayload(" 菜单 ", " càidān ", " menu ",
                            " 请给我菜单。 ", " Qǐng gěi wǒ càidān. ",
                            " Please give me the menu. ", "  \u3000 "),
                    cardPayload("米饭", "mǐfàn", "cooked rice",
                            "   ", "\t", "", " \n ")));
            assertThat(batchResponse.statusCode()).isEqualTo(201);

            var savedItems = json.readTree(batchResponse.body()).get("items");
            assertThat(savedItems).hasSize(2);

            var menu = savedItems.get(0);
            assertThat(menu.get("term").asString()).isEqualTo("菜单");
            assertThat(menu.get("pronunciation").asString()).isEqualTo("càidān");
            assertThat(menu.get("meaning").asString()).isEqualTo("menu");
            assertThat(menu.get("exampleSentence").asString()).isEqualTo("请给我菜单。");
            assertThat(menu.get("exampleSentencePinyin").asString()).isEqualTo("Qǐng gěi wǒ càidān.");
            assertThat(menu.get("sentenceTranslation").asString()).isEqualTo("Please give me the menu.");
            assertThat(menu.get("notes").isNull()).isTrue();
            assertThat(menu.get("languageCode").asString()).isEqualTo("zh-Hans");
            assertThat(Instant.parse(menu.get("createdAt").asString()))
                    .isEqualTo(Instant.parse(menu.get("updatedAt").asString()));

            var rice = savedItems.get(1);
            assertThat(rice.get("term").asString()).isEqualTo("米饭");
            assertThat(rice.get("pronunciation").asString()).isEqualTo("mǐfàn");
            assertThat(rice.get("meaning").asString()).isEqualTo("cooked rice");
            assertThat(rice.get("exampleSentence").isNull()).isTrue();
            assertThat(rice.get("exampleSentencePinyin").isNull()).isTrue();
            assertThat(rice.get("sentenceTranslation").isNull()).isTrue();
            assertThat(rice.get("notes").isNull()).isTrue();
            assertThat(rice.get("languageCode").asString()).isEqualTo("zh-Hans");

            assertThat(loadCardRow(menu.get("id").asLong())).containsEntry("notes", null);
            Map<String, Object> riceRow = loadCardRow(rice.get("id").asLong());
            assertThat(riceRow).containsEntry("example_sentence", null)
                    .containsEntry("example_sentence_pinyin", null)
                    .containsEntry("sentence_translation", null)
                    .containsEntry("notes", null);

            var collection = list(client);
            assertThat(collection.get("total").asInt()).isEqualTo(3);
            assertThat(collection.get("items")).containsExactly(rice, menu, water);
            assertThat(loadCardRow(water.get("id").asLong())).isEqualTo(waterRow);

            var repeatedResponse = postBatch(client, cookie, csrf, List.of(
                    cardPayload("水", "shuǐ", "water (second)")));
            assertThat(repeatedResponse.statusCode()).isEqualTo(201);
            var repeatedItems = json.readTree(repeatedResponse.body()).get("items");
            assertThat(repeatedItems).hasSize(1);
            var secondWater = repeatedItems.get(0);
            assertThat(secondWater.get("id").asLong()).isNotEqualTo(water.get("id").asLong());
            assertThat(secondWater.get("term").asString()).isEqualTo("水");
            assertThat(secondWater.get("pronunciation").asString()).isEqualTo("shuǐ");
            assertThat(secondWater.get("meaning").asString()).isEqualTo("water (second)");
            assertThat(secondWater.get("languageCode").asString()).isEqualTo("zh-Hans");

            var finalCollection = list(client);
            assertThat(finalCollection.get("total").asInt()).isEqualTo(4);
            assertThat(finalCollection.get("items")).containsExactly(secondWater, rice, menu, water);
            assertThat(loadCardRow(water.get("id").asLong())).isEqualTo(waterRow);
        }
    }

    @Test
    void failureAfterFirstInsertRollsBackEntireBatch() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            var water = create(client, cookie, csrf, Map.of(
                    "term", "水", "pronunciation", "shuǐ", "meaning", "water"));

            try (Connection conn = migratorConnection(); Statement stmt = conn.createStatement()) {
                stmt.execute("""
                        CREATE OR REPLACE FUNCTION public.batch_test_fail_on_trigger_term()
                        RETURNS TRIGGER AS $$
                        BEGIN
                            IF NEW.term = 'TRIGGER_FAIL_SECOND' THEN
                                RAISE EXCEPTION 'Simulated failure on second insert';
                            END IF;
                            RETURN NEW;
                        END;
                        $$ LANGUAGE plpgsql
                        """);
                stmt.execute("""
                        CREATE TRIGGER trg_batch_test_fail_second
                            BEFORE INSERT ON public.flashcards
                            FOR EACH ROW
                            EXECUTE FUNCTION public.batch_test_fail_on_trigger_term()
                        """);
            }

            try {
                var response = postBatch(client, cookie, csrf, List.of(
                        cardPayload("菜单", "càidān", "menu"),
                        cardPayload("TRIGGER_FAIL_SECOND", "cèshì", "simulated failure")));
                assertThat(response.statusCode()).isEqualTo(500);
                var error = json.readTree(response.body());
                assertThat(error.get("code").asString()).isEqualTo("INTERNAL_ERROR");
                assertThat(error.get("fieldErrors")).isEqualTo(json.readTree("{}"));
                assertThat(error.get("message").asString())
                        .isNotBlank()
                        .doesNotContain("TRIGGER_FAIL_SECOND", "Simulated failure");
                assertThat(response.body()).doesNotContain("TRIGGER_FAIL_SECOND", "Simulated failure");
            } finally {
                try (Connection conn = migratorConnection(); Statement stmt = conn.createStatement()) {
                    stmt.execute("DROP TRIGGER IF EXISTS trg_batch_test_fail_second ON public.flashcards");
                    stmt.execute("DROP FUNCTION IF EXISTS public.batch_test_fail_on_trigger_term()");
                }
            }

            assertThat(jdbc.queryForObject("select count(*) from flashcards", Long.class)).isEqualTo(1L);
            assertThat(jdbc.queryForList("select term from flashcards", String.class)).containsExactly("水");
            var collection = list(client);
            assertThat(collection.get("total").asInt()).isEqualTo(1);
            assertThat(collection.get("items")).containsExactly(water);
        }
    }

    @Test
    void databaseSchemaHasOnlyExpectedApplicationAndFlywayTables() {
        List<String> tables = jdbc.queryForList(
                "select tablename from pg_tables where schemaname = 'public' order by tablename",
                String.class);
        assertThat(tables).containsExactly(
                "categories",
                "decks",
                "flashcard_categories",
                "flashcards",
                "flyway_schema_history",
                "folders");
    }

    private Connection migratorConnection() throws SQLException {
        return DriverManager.getConnection(POSTGRES.getJdbcUrl(), "flingocard_migrator", "temporary-migrator");
    }

    private Map<String, Object> loadCardRow(long id) {
        return jdbc.queryForMap("""
                select id, term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                       sentence_translation, notes, language_code, created_at, updated_at
                from flashcards where id = ?
                """, id);
    }

    private HttpResponse<String> postBatch(
            HttpClient client, String cookie, JsonNode csrf, List<Map<String, Object>> items) throws Exception {
        return send(client, write("/api/flashcards/batch", cookie, csrf)
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(Map.of("items", items))))
                .build());
    }

    private void assertValidationError(HttpResponse<String> response, String expectedFieldKey) {
        assertThat(response.statusCode()).isEqualTo(400);
        var error = json.readTree(response.body());
        assertThat(error.get("code").asString()).isEqualTo("VALIDATION_ERROR");
        assertThat(error.get("fieldErrors").get(expectedFieldKey).asString()).isNotBlank();
    }

    private static Map<String, Object> cardPayload(String term, String pronunciation, String meaning) {
        return cardPayload(term, pronunciation, meaning, null, null, null, null);
    }

    private static Map<String, Object> cardPayload(
            String term,
            String pronunciation,
            String meaning,
            String exampleSentence,
            String exampleSentencePinyin,
            String sentenceTranslation,
            String notes) {
        Map<String, Object> card = new LinkedHashMap<>();
        card.put("term", term);
        card.put("pronunciation", pronunciation);
        card.put("meaning", meaning);
        card.put("exampleSentence", exampleSentence);
        card.put("exampleSentencePinyin", exampleSentencePinyin);
        card.put("sentenceTranslation", sentenceTranslation);
        card.put("notes", notes);
        return card;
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
