package com.flingocard;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.HashMap;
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
class OrganizationPostgresIT {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17")
            .withDatabaseName("flingocard_it")
            .withInitScript("postgres-roles.sql");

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
    void resetDatabase() {
        assertThat(jdbc.queryForObject("select current_database()", String.class)).isEqualTo("flingocard_it");
        jdbc.update("delete from flashcard_categories");
        jdbc.update("delete from flashcards");
        jdbc.update("delete from decks");
        jdbc.update("delete from folders");
        jdbc.update("delete from categories");
    }

    @Test
    void groupCrudValidationUnicodeConflictsAndNonDestructiveDeletesWorkEndToEnd() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            // Create cards first (verified to remain unfiled and retain exact timestamps/order).
            var studyCard = createCard(client, cookie, csrf, "学习", "xuéxí", "to study");
            var waterCard = createCard(client, cookie, csrf, "水", "shuǐ", "water");
            Map<String, Object> studyBefore = loadCardRow(studyCard.get("id").asLong());
            Map<String, Object> waterBefore = loadCardRow(waterCard.get("id").asLong());

            // 1. Validation rejections (blank, control chars anywhere before trim, >80 code points, reserved Unfiled).
            assertNameValidation(postJson(client, cookie, csrf, "/api/folders", Map.of("name", "  \u3000 ")));
            assertNameValidation(postJson(client, cookie, csrf, "/api/folders", Map.of("name", "\tHSK 1")));
            assertNameValidation(postJson(client, cookie, csrf, "/api/folders", Map.of("name", "HSK 1\n")));
            assertNameValidation(postJson(client, cookie, csrf, "/api/folders", Map.of("name", "HSK\u00851")));
            String emoji80 = "\uD83D\uDE00".repeat(80);
            String emoji81 = "\uD83D\uDE00".repeat(81);
            assertNameValidation(postJson(client, cookie, csrf, "/api/folders", Map.of("name", emoji81)));
            assertNameValidation(postJson(client, cookie, csrf, "/api/decks", Map.of("name", "Unfiled")));
            assertNameValidation(postJson(client, cookie, csrf, "/api/decks", Map.of("name", "  UNFILED  ")));

            // Folder and category may still use "Unfiled" as a group name if created; deck may not.
            // Also verify 80 astral-plane code points and 80 İ (expands under Locale.ROOT lowercasing) succeed.
            var emojiFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", " " + emoji80 + " "));
            assertThat(emojiFolder.get("name").asString()).isEqualTo(emoji80);
            var dottedIFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "İ".repeat(80)));
            assertThat(dottedIFolder.get("name").asString()).isEqualTo("İ".repeat(80));
            deleteNoContent(client, cookie, csrf, "/api/folders/" + emojiFolder.get("id").asLong());
            deleteNoContent(client, cookie, csrf, "/api/folders/" + dottedIFolder.get("id").asLong());

            // 2. Chinese names, surrounding Unicode whitespace stripping, distinct tones (xué vs xuě).
            var hsk1 = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "　HSK 1　"));
            assertThat(hsk1.get("name").asString()).isEqualTo("HSK 1");
            var chineseFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "第一阶段"));
            var tone1 = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "xué"));
            var tone3 = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "xuě"));
            assertThat(tone1.get("id").asLong()).isNotEqualTo(tone3.get("id").asLong());

            // Duplicate conflicts (case, NFC/NFD normalization, across folders for decks).
            assertNameConflict(postJson(client, cookie, csrf, "/api/folders", Map.of("name", "hsk 1")));
            var nfcCat = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Café"));
            assertNameConflict(postJson(client, cookie, csrf, "/api/categories", Map.of("name", "cafe\u0301")));

            long hsk1Id = hsk1.get("id").asLong();
            long chineseFolderId = chineseFolder.get("id").asLong();
            var lesson1 = postCreated(client, cookie, csrf, "/api/decks", Map.of("name", "Lesson 1", "folderId", hsk1Id));
            var lesson2 = postCreated(client, cookie, csrf, "/api/decks", Map.of("name", "Lesson 2", "folderId", hsk1Id));
            assertNameConflict(postJson(client, cookie, csrf, "/api/decks", Map.of("name", "lesson 1", "folderId", chineseFolderId)));
            assertMissing(postJson(client, cookie, csrf, "/api/decks", Map.of("name", "Orphan", "folderId", 999999L)));

            // 3. Self-rename (id <> ?) and move deck between folders & top level (null folderId).
            long lesson1Id = lesson1.get("id").asLong();
            long lesson2Id = lesson2.get("id").asLong();
            var renamedSelf = putOk(client, cookie, csrf, "/api/decks/" + lesson1Id, Map.of("name", "lesson 1", "folderId", chineseFolderId));
            assertThat(renamedSelf.get("name").asString()).isEqualTo("lesson 1");
            assertThat(renamedSelf.get("folderId").asLong()).isEqualTo(chineseFolderId);

            // Duplicate against a DIFFERENT group on PUT must still 409 NAME_CONFLICT.
            assertNameConflict(putJson(client, cookie, csrf, "/api/decks/" + lesson2Id, Map.of("name", "LESSON 1", "folderId", hsk1Id)));

            // Move lesson 1 back to top level (null folderId).
            var movedTopLevel = putOk(client, cookie, csrf, "/api/decks/" + lesson1Id,
                    new java.util.HashMap<>() {{ put("name", "Lesson 1"); put("folderId", null); }});
            assertThat(movedTopLevel.get("folderId").isNull()).isTrue();

            // Put lesson 1 in HSK 1 alongside lesson 2, then delete folder HSK 1 -> both decks become top level.
            putOk(client, cookie, csrf, "/api/decks/" + lesson1Id, Map.of("name", "Lesson 1", "folderId", hsk1Id));
            deleteNoContent(client, cookie, csrf, "/api/folders/" + hsk1Id);

            var orgAfterFolderDelete = get(client, "/api/organization");
            assertThat(orgAfterFolderDelete.get("folders")).extracting(node -> node.get("name").asString())
                    .containsExactly("第一阶段");
            assertThat(orgAfterFolderDelete.get("decks")).extracting(
                    node -> node.get("name").asString(),
                    node -> node.get("folderId").isNull())
                    .containsExactlyInAnyOrder(
                            org.assertj.core.groups.Tuple.tuple("Lesson 1", true),
                            org.assertj.core.groups.Tuple.tuple("Lesson 2", true));

            // 4. Deleting a deck unfiles its cards cleanly; deleting a category removes only its links;
            // deleting a card removes only its own category links.
            jdbc.update("UPDATE flashcards SET deck_id = ? WHERE id = ?", lesson2Id, waterCard.get("id").asLong());
            jdbc.update("INSERT INTO flashcard_categories (flashcard_id, category_id) VALUES (?, ?), (?, ?)",
                    waterCard.get("id").asLong(), nfcCat.get("id").asLong(),
                    studyCard.get("id").asLong(), nfcCat.get("id").asLong());
            jdbc.update("INSERT INTO flashcard_categories (flashcard_id, category_id) VALUES (?, ?)",
                    studyCard.get("id").asLong(), tone1.get("id").asLong());

            deleteNoContent(client, cookie, csrf, "/api/decks/" + lesson2Id);
            assertThat(loadCardRow(waterCard.get("id").asLong())).isEqualTo(waterBefore);
            assertThat(jdbc.queryForObject(
                    "select deck_id from flashcards where id = ?", Long.class, waterCard.get("id").asLong())).isNull();
            assertThat(jdbc.queryForList(
                    "select category_id from flashcard_categories where flashcard_id = ?",
                    Long.class, waterCard.get("id").asLong())).containsExactly(nfcCat.get("id").asLong());

            deleteNoContent(client, cookie, csrf, "/api/categories/" + nfcCat.get("id").asLong());
            assertThat(loadCardRow(waterCard.get("id").asLong())).isEqualTo(waterBefore);
            assertThat(loadCardRow(studyCard.get("id").asLong())).isEqualTo(studyBefore);
            assertThat(jdbc.queryForList(
                    "select category_id from flashcard_categories where flashcard_id = ?",
                    Long.class, waterCard.get("id").asLong())).isEmpty();
            assertThat(jdbc.queryForList(
                    "select category_id from flashcard_categories where flashcard_id = ?",
                    Long.class, studyCard.get("id").asLong())).containsExactly(tone1.get("id").asLong());

            // Deleting studyCard removes only studyCard and its category links.
            deleteNoContent(client, cookie, csrf, "/api/flashcards/" + studyCard.get("id").asLong());
            assertThat(jdbc.queryForObject(
                    "select count(*) from flashcard_categories where flashcard_id = ?",
                    Long.class, studyCard.get("id").asLong())).isZero();
            assertThat(get(client, "/api/flashcards").get("total").asInt()).isEqualTo(1);
            assertThat(loadCardRow(waterCard.get("id").asLong())).isEqualTo(waterBefore);
        }
    }

    @Test
    void cardAssignmentTransitionsValidationAndMidReplacementRollbackPreserveTimestampsAndIntegrity() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            var water = createCard(client, cookie, csrf, "水", "shuǐ", "water");
            var tea = createCard(client, cookie, csrf, "茶", "chá", "tea");
            long waterId = water.get("id").asLong();
            Map<String, Object> waterRowInitial = loadCardRow(waterId);

            var hsk1 = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "HSK 1"));
            long hsk1Id = hsk1.get("id").asLong();
            var lesson1 = postCreated(client, cookie, csrf, "/api/decks", Map.of("name", "Lesson 1", "folderId", hsk1Id));
            var lesson2 = postCreated(client, cookie, csrf, "/api/decks", Map.of("name", "Lesson 2", "folderId", hsk1Id));
            var drinks = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Drinks"));
            var nouns = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Nouns"));
            long lesson1Id = lesson1.get("id").asLong();
            long lesson2Id = lesson2.get("id").asLong();
            long drinksId = drinks.get("id").asLong();
            long nounsId = nouns.get("id").asLong();

            // A34: file 水 in Lesson 1 with Drinks + Nouns -> move to Lesson 2 -> remove one category -> unfile -> refile + edit card.
            var assigned = putOk(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson1Id, "categoryIds", List.of(nounsId, drinksId)));
            assertThat(assigned).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":%d,"categoryIds":[%d,%d]}
                    """.formatted(waterId, lesson1Id, drinksId, nounsId)));
            assertThat(loadCardRow(waterId)).isEqualTo(waterRowInitial);

            var movedDeck = putOk(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson2Id, "categoryIds", List.of(drinksId, nounsId)));
            assertThat(movedDeck.get("deckId").asLong()).isEqualTo(lesson2Id);
            assertThat(loadCardRow(waterId)).isEqualTo(waterRowInitial);

            var removedCat = putOk(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson2Id, "categoryIds", List.of(drinksId)));
            assertThat(removedCat.get("categoryIds")).containsExactly(json.readTree(String.valueOf(drinksId)));

            var clearedBody = new HashMap<String, Object>();
            clearedBody.put("deckId", null);
            clearedBody.put("categoryIds", List.of());
            var unfiled = putOk(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization", clearedBody);
            assertThat(unfiled).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":null,"categoryIds":[]}
                    """.formatted(waterId)));
            assertThat(get(client, "/api/organization").get("assignments")).isEmpty();
            assertThat(loadCardRow(waterId)).isEqualTo(waterRowInitial);

            // Re-assign and verify ordinary card edit preserves assignments while collection order stays unchanged.
            putOk(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson1Id, "categoryIds", List.of(drinksId)));
            putOk(client, cookie, csrf, "/api/flashcards/" + waterId, Map.of(
                    "term", "水", "pronunciation", "shuǐ", "meaning", "drinking water"));
            var orgAfterEdit = get(client, "/api/organization");
            assertThat(orgAfterEdit.get("assignments")).hasSize(1);
            assertThat(orgAfterEdit.get("assignments").get(0)).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":%d,"categoryIds":[%d]}
                    """.formatted(waterId, lesson1Id, drinksId)));
            assertThat(get(client, "/api/flashcards").get("items"))
                    .extracting(item -> item.get("id").asLong())
                    .containsExactly(tea.get("id").asLong(), waterId);

            // A35 rejections leave original assignment intact.
            assertMissing(putJson(client, cookie, csrf, "/api/flashcards/999999/organization",
                    Map.of("deckId", lesson1Id, "categoryIds", List.of(drinksId))));
            assertMissing(putJson(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", 999999L, "categoryIds", List.of(drinksId))));
            assertMissing(putJson(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson1Id, "categoryIds", List.of(drinksId, 999999L))));

            var dupResp = putJson(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson2Id, "categoryIds", List.of(drinksId, drinksId)));
            assertThat(dupResp.statusCode()).isEqualTo(400);
            assertThat(json.readTree(dupResp.body()).get("code").asString()).isEqualTo("VALIDATION_ERROR");
            assertThat(json.readTree(dupResp.body()).get("fieldErrors").get("categoryIds").asString()).isNotBlank();

            var noCsrf = client.send(
                    request("/api/flashcards/" + waterId + "/organization")
                            .header("Content-Type", "application/json")
                            .PUT(HttpRequest.BodyPublishers.ofString("{\"deckId\":null,\"categoryIds\":[]}"))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(noCsrf.statusCode()).isEqualTo(403);
            assertThat(json.readTree(noCsrf.body()).get("code").asString()).isEqualTo("CSRF_INVALID");

            // A35 mid-replacement DB failure rolls back deck UPDATE, category DELETE, and earlier INSERT.
            try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), "flingocard_migrator", "temporary-migrator");
                    Statement stmt = conn.createStatement()) {
                stmt.execute("""
                        CREATE OR REPLACE FUNCTION public.org_test_fail_on_category()
                        RETURNS TRIGGER AS $$
                        BEGIN
                            IF NEW.category_id = %d THEN
                                RAISE EXCEPTION 'Simulated failure on second category insert';
                            END IF;
                            RETURN NEW;
                        END;
                        $$ LANGUAGE plpgsql
                        """.formatted(nounsId));
                stmt.execute("""
                        CREATE TRIGGER trg_org_test_fail_second_category
                            BEFORE INSERT ON public.flashcard_categories
                            FOR EACH ROW
                            EXECUTE FUNCTION public.org_test_fail_on_category()
                        """);
            }

            try {
                var rolledBack = putJson(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                        Map.of("deckId", lesson2Id, "categoryIds", List.of(nounsId, drinksId)));
                assertThat(rolledBack.statusCode()).isEqualTo(500);
                var error = json.readTree(rolledBack.body());
                assertThat(error.get("code").asString()).isEqualTo("INTERNAL_ERROR");
                assertThat(error.get("fieldErrors")).isEqualTo(json.readTree("{}"));
                assertThat(rolledBack.body()).doesNotContain("Simulated failure");
            } finally {
                try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), "flingocard_migrator", "temporary-migrator");
                        Statement stmt = conn.createStatement()) {
                    stmt.execute("DROP TRIGGER IF EXISTS trg_org_test_fail_second_category ON public.flashcard_categories");
                    stmt.execute("DROP FUNCTION IF EXISTS public.org_test_fail_on_category()");
                }
            }

            assertThat(get(client, "/api/organization").get("assignments").get(0)).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":%d,"categoryIds":[%d]}
                    """.formatted(waterId, lesson1Id, drinksId)));
        }
    }

    private void assertNameValidation(HttpResponse<String> response) {
        assertThat(response.statusCode()).isEqualTo(400);
        var error = json.readTree(response.body());
        assertThat(error.get("code").asString()).isEqualTo("VALIDATION_ERROR");
        assertThat(error.get("fieldErrors").get("name").asString()).isNotBlank();
    }

    private void assertNameConflict(HttpResponse<String> response) {
        assertThat(response.statusCode()).isEqualTo(409);
        var error = json.readTree(response.body());
        assertThat(error.get("code").asString()).isEqualTo("NAME_CONFLICT");
        assertThat(error.get("fieldErrors").get("name").asString()).isNotBlank();
    }

    private void assertMissing(HttpResponse<String> response) {
        assertThat(response.statusCode()).isEqualTo(404);
        var error = json.readTree(response.body());
        assertThat(error.get("code").asString()).isEqualTo("NOT_FOUND");
        assertThat(error.get("fieldErrors")).isEqualTo(json.readTree("{}"));
    }

    private Map<String, Object> loadCardRow(long id) {
        return jdbc.queryForMap("""
                select id, term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                       sentence_translation, notes, language_code, created_at, updated_at
                from flashcards where id = ?
                """, id);
    }

    private JsonNode postCreated(HttpClient client, String cookie, JsonNode csrf, String path, Map<String, Object> body)
            throws Exception {
        var response = postJson(client, cookie, csrf, path, body);
        assertThat(response.statusCode()).isEqualTo(201);
        JsonNode created = json.readTree(response.body());
        assertThat(response.headers().firstValue("location")).contains(path + "/" + created.get("id").asLong());
        return created;
    }

    private JsonNode putOk(HttpClient client, String cookie, JsonNode csrf, String path, Map<String, Object> body)
            throws Exception {
        var response = putJson(client, cookie, csrf, path, body);
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body());
    }

    private void deleteNoContent(HttpClient client, String cookie, JsonNode csrf, String path) throws Exception {
        var response = client.send(
                request(path).header("Cookie", cookie)
                        .header(csrf.get("headerName").asString(), csrf.get("token").asString())
                        .DELETE().build(),
                HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(204);
        assertThat(response.body()).isEmpty();
    }

    private HttpResponse<String> postJson(HttpClient client, String cookie, JsonNode csrf, String path, Object body)
            throws Exception {
        return client.send(write(path, cookie, csrf)
                .POST(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)))
                .build(), HttpResponse.BodyHandlers.ofString());
    }

    private HttpResponse<String> putJson(HttpClient client, String cookie, JsonNode csrf, String path, Object body)
            throws Exception {
        return client.send(write(path, cookie, csrf)
                .PUT(HttpRequest.BodyPublishers.ofString(json.writeValueAsString(body)))
                .build(), HttpResponse.BodyHandlers.ofString());
    }

    private JsonNode createCard(HttpClient client, String cookie, JsonNode csrf, String term, String pinyin, String meaning)
            throws Exception {
        var response = postJson(client, cookie, csrf, "/api/flashcards",
                Map.of("term", term, "pronunciation", pinyin, "meaning", meaning));
        assertThat(response.statusCode()).isEqualTo(201);
        return json.readTree(response.body());
    }

    private JsonNode csrf(HttpClient client) throws Exception {
        return get(client, "/api/csrf");
    }

    private JsonNode get(HttpClient client, String path) throws Exception {
        var response = client.send(request(path).GET().build(), HttpResponse.BodyHandlers.ofString());
        assertThat(response.statusCode()).isEqualTo(200);
        return json.readTree(response.body());
    }

    private HttpRequest.Builder request(String path) {
        return HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + path));
    }

    private HttpRequest.Builder write(String path, String cookie, JsonNode csrf) {
        return request(path).header("Cookie", cookie)
                .header(csrf.get("headerName").asString(), csrf.get("token").asString())
                .header("Content-Type", "application/json");
    }
}
