package com.flingocard;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.ValueSource;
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

    @Test
    void a41GroupCreateAndRenameUnicodeValidationAndConflicts() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            var seedFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "Seed Folder"));
            var cafeFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "Café"));
            long seedFolderId = seedFolder.get("id").asLong();

            var seedDeck = postCreated(client, cookie, csrf, "/api/decks",
                    Map.of("name", "Seed Deck", "folderId", seedFolderId));
            postCreated(client, cookie, csrf, "/api/decks", Map.of("name", "Deck Café", "folderId", seedFolderId));
            long seedDeckId = seedDeck.get("id").asLong();

            var seedCategory = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Seed Category"));
            postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Category Café"));
            long seedCategoryId = seedCategory.get("id").asLong();

            var snapshotBeforeRejections = snapshotGroups();

            List<String> invalidNames = List.of(
                    "",
                    "   ",
                    "\u00A0",
                    "\u202F",
                    "\u3000",
                    "\uFEFF",
                    " \u00A0\u202F\u3000\uFEFF ",
                    "\tName",
                    "Name\n",
                    "Na\rme",
                    "\u0000",
                    "A\u007FB",
                    "\u0085Top",
                    "End\u009F",
                    "\u00A0\tName\uFEFF",
                    "\uD83D\uDE00".repeat(81),
                    "a".repeat(81));

            for (String invalid : invalidNames) {
                assertNameValidation(postJson(client, cookie, csrf, "/api/folders", Map.of("name", invalid)));
                assertNameValidation(putJson(client, cookie, csrf, "/api/folders/" + seedFolderId, Map.of("name", invalid)));
                assertNameValidation(postJson(client, cookie, csrf, "/api/decks",
                        Map.of("name", invalid, "folderId", seedFolderId)));
                assertNameValidation(putJson(client, cookie, csrf, "/api/decks/" + seedDeckId,
                        Map.of("name", invalid, "folderId", seedFolderId)));
                assertNameValidation(postJson(client, cookie, csrf, "/api/categories", Map.of("name", invalid)));
                assertNameValidation(putJson(client, cookie, csrf, "/api/categories/" + seedCategoryId, Map.of("name", invalid)));
            }

            for (String unfiledVariant : List.of("Unfiled", "  UNFILED  ", "\u00A0UNFILED\uFEFF")) {
                assertNameValidation(postJson(client, cookie, csrf, "/api/decks",
                        Map.of("name", unfiledVariant, "folderId", seedFolderId)));
                assertNameValidation(putJson(client, cookie, csrf, "/api/decks/" + seedDeckId,
                        Map.of("name", unfiledVariant, "folderId", seedFolderId)));
            }

            for (String nfdDup : List.of("cafe\u0301", "\u00A0CAFE\u0301\uFEFF")) {
                assertNameConflict(postJson(client, cookie, csrf, "/api/folders", Map.of("name", nfdDup)));
                assertNameConflict(putJson(client, cookie, csrf, "/api/folders/" + seedFolderId, Map.of("name", nfdDup)));
            }
            for (String deckNfdDup : List.of("deck cafe\u0301", "\u00A0DECK CAFE\u0301\uFEFF")) {
                assertNameConflict(postJson(client, cookie, csrf, "/api/decks",
                        Map.of("name", deckNfdDup, "folderId", seedFolderId)));
                assertNameConflict(putJson(client, cookie, csrf, "/api/decks/" + seedDeckId,
                        Map.of("name", deckNfdDup, "folderId", seedFolderId)));
            }
            for (String catNfdDup : List.of("category cafe\u0301", "\u00A0CATEGORY CAFE\u0301\uFEFF")) {
                assertNameConflict(postJson(client, cookie, csrf, "/api/categories",
                        Map.of("name", catNfdDup)));
                assertNameConflict(putJson(client, cookie, csrf, "/api/categories/" + seedCategoryId,
                        Map.of("name", catNfdDup)));
            }

            assertThat(snapshotGroups()).isEqualTo(snapshotBeforeRejections);

            // Self-rename with NFC-equivalent name succeeds without false conflict.
            var selfRenamedCafe = putOk(client, cookie, csrf, "/api/folders/" + cafeFolder.get("id").asLong(),
                    Map.of("name", "\u00A0cafe\u0301\uFEFF"));
            assertThat(selfRenamedCafe.get("name").asString()).isEqualTo("cafe\u0301");

            // Padded valid names and internal NBSP preservation on create & rename for folder, deck, category.
            var hskFolder = postCreated(client, cookie, csrf, "/api/folders",
                    Map.of("name", "\u00A0\uFEFF HSK 1 \u3000\u202F"));
            assertThat(hskFolder.get("name").asString()).isEqualTo("HSK 1");
            var hskFolderRenamed = putOk(client, cookie, csrf, "/api/folders/" + hskFolder.get("id").asLong(),
                    Map.of("name", "\u2007\u2028\u2029 HSK\u00A01 \uFEFF"));
            assertThat(hskFolderRenamed.get("name").asString()).isEqualTo("HSK\u00A01");

            var lessonDeck = postCreated(client, cookie, csrf, "/api/decks",
                    Map.of("name", "\u00A0\uFEFF Lesson 1 \u3000\u202F", "folderId", hskFolder.get("id").asLong()));
            assertThat(lessonDeck.get("name").asString()).isEqualTo("Lesson 1");
            var lessonDeckRenamed = putOk(client, cookie, csrf, "/api/decks/" + lessonDeck.get("id").asLong(),
                    Map.of("name", "\u2007\u2028\u2029 Lesson\u00A01 \uFEFF", "folderId", hskFolder.get("id").asLong()));
            assertThat(lessonDeckRenamed.get("name").asString()).isEqualTo("Lesson\u00A01");

            var drinksCat = postCreated(client, cookie, csrf, "/api/categories",
                    Map.of("name", "\u00A0\uFEFF Drinks \u3000\u202F"));
            assertThat(drinksCat.get("name").asString()).isEqualTo("Drinks");
            var drinksCatRenamed = putOk(client, cookie, csrf, "/api/categories/" + drinksCat.get("id").asLong(),
                    Map.of("name", "\u2007\u2028\u2029 Drinks\u00A01 \uFEFF"));
            assertThat(drinksCatRenamed.get("name").asString()).isEqualTo("Drinks\u00A01");

            // 80-code-point padded create & rename across folder, deck, category.
            String emoji80 = "\uD83D\uDE00".repeat(80);
            String paddedEmoji80 = "\u00A0\uFEFF" + emoji80 + "\u3000\u202F";
            var emojiFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", paddedEmoji80));
            assertThat(emojiFolder.get("name").asString()).isEqualTo(emoji80);
            assertThat(putOk(client, cookie, csrf, "/api/folders/" + emojiFolder.get("id").asLong(),
                    Map.of("name", "\u202F" + emoji80 + "\u00A0")).get("name").asString()).isEqualTo(emoji80);

            var emojiDeck = postCreated(client, cookie, csrf, "/api/decks",
                    Map.of("name", paddedEmoji80, "folderId", seedFolderId));
            assertThat(emojiDeck.get("name").asString()).isEqualTo(emoji80);
            assertThat(putOk(client, cookie, csrf, "/api/decks/" + emojiDeck.get("id").asLong(),
                    Map.of("name", "\u202F" + emoji80 + "\u00A0", "folderId", seedFolderId)).get("name").asString())
                    .isEqualTo(emoji80);

            var emojiCat = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", paddedEmoji80));
            assertThat(emojiCat.get("name").asString()).isEqualTo(emoji80);
            assertThat(putOk(client, cookie, csrf, "/api/categories/" + emojiCat.get("id").asLong(),
                    Map.of("name", "\u202F" + emoji80 + "\u00A0")).get("name").asString()).isEqualTo(emoji80);

            // Padded "Unfiled" remains permitted on folders and categories, only forbidden on decks.
            assertThat(postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "\u00A0UNFILED\uFEFF"))
                    .get("name").asString()).isEqualTo("UNFILED");
            assertThat(postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "\u00A0UNFILED\uFEFF"))
                    .get("name").asString()).isEqualTo("UNFILED");

            var org = get(client, "/api/organization");
            assertThat(org.get("folders")).extracting(n -> n.get("name").asString())
                    .contains("Seed Folder", "cafe\u0301", "HSK\u00A01", emoji80, "UNFILED");
            assertThat(org.get("decks")).extracting(n -> n.get("name").asString())
                    .contains("Seed Deck", "Deck Café", "Lesson\u00A01", emoji80);
            assertThat(org.get("categories")).extracting(n -> n.get("name").asString())
                    .contains("Seed Category", "Category Café", "Drinks\u00A01", emoji80, "UNFILED");
        }
    }

    @ParameterizedTest
    @ValueSource(strings = {"folders", "decks", "categories"})
    void legacyPaddedNamesBlockEquivalentCreatesAndRenamesWithoutRewritingRows(String table) throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();
            String path = "/api/" + table;
            // Sprint 3 stripped neither the NBSP nor the BOM, leaving the padding in both columns.
            String insert = "INSERT INTO " + table + " (name, comparison_key) VALUES (?, ?) RETURNING id";
            long padded = jdbc.queryForObject(insert, Long.class,
                    "\u00A0\u2007Cafe\u0301\u202F\uFEFF", "\u00A0\u2007café\u202F\uFEFF");
            long blank = jdbc.queryForObject(insert, Long.class, "\u00A0", "\u00A0");
            long other = postCreated(client, cookie, csrf, path, Map.of("name", "Other")).get("id").asLong();
            var before = snapshotGroups();

            assertNameConflict(postJson(client, cookie, csrf, path, Map.of("name", "CAFÉ")));
            assertNameConflict(putJson(client, cookie, csrf, path + "/" + other, Map.of("name", "\u3000cafe\u0301")));
            assertNameConflict(putJson(client, cookie, csrf, path + "/" + blank, Map.of("name", "Café")));
            assertThat(snapshotGroups()).isEqualTo(before);

            var repaired = putOk(client, cookie, csrf, path + "/" + blank, Map.of("name", "Repaired"));
            assertThat(repaired.get("id").asLong()).isEqualTo(blank);
            assertThat(snapshotGroups().get(table).getFirst()).isEqualTo(before.get(table).getFirst());
            var renamed = putOk(client, cookie, csrf, path + "/" + padded, Map.of("name", "Café"));
            assertThat(renamed.get("id").asLong()).isEqualTo(padded);
            assertThat(snapshotGroups().get(table).getFirst())
                    .containsEntry("name", "Café").containsEntry("comparison_key", "café");
        }
    }

    @Test
    void a42PreExistingV3BlankRowsAreReadableAndExplicitlyRepairableWithoutSideEffects() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            var water = createCard(client, cookie, csrf, "水", "shuǐ", "water");
            var tea = createCard(client, cookie, csrf, "茶", "chá", "tea");
            long waterId = water.get("id").asLong();
            long teaId = tea.get("id").asLong();

            var normalFolder = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "Normal Folder"));
            long normalFolderId = normalFolder.get("id").asLong();
            var normalDeck = postCreated(client, cookie, csrf, "/api/decks",
                    Map.of("name", "Normal Deck", "folderId", normalFolderId));
            long normalDeckId = normalDeck.get("id").asLong();
            var normalCat = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Normal Category"));
            long normalCatId = normalCat.get("id").asLong();
            putOk(client, cookie, csrf, "/api/flashcards/" + teaId + "/organization",
                    Map.of("deckId", normalDeckId, "categoryIds", List.of(normalCatId)));

            // Seed pre-existing V3 Unicode-blank rows directly in PostgreSQL.
            long blankFolderId = jdbc.queryForObject(
                    "INSERT INTO public.folders (name, comparison_key) VALUES (?, ?) RETURNING id",
                    Long.class, "\u00A0", "\u00a0");
            long blankDeckId = jdbc.queryForObject(
                    "INSERT INTO public.decks (name, comparison_key, folder_id) VALUES (?, ?, ?) RETURNING id",
                    Long.class, "\u00A0", "\u00a0", blankFolderId);
            long blankCategoryId = jdbc.queryForObject(
                    "INSERT INTO public.categories (name, comparison_key) VALUES (?, ?) RETURNING id",
                    Long.class, "\u00A0", "\u00a0");
            jdbc.update("UPDATE public.flashcards SET deck_id = ? WHERE id = ?", blankDeckId, waterId);
            jdbc.update("INSERT INTO public.flashcard_categories (flashcard_id, category_id) VALUES (?, ?)",
                    waterId, blankCategoryId);

            Map<String, Object> waterSnapshot = loadFullCardRow(waterId);
            Map<String, Object> teaSnapshot = loadFullCardRow(teaId);
            List<Map<String, Object>> cardCategoriesSnapshot = snapshotCardAssignments();
            List<Long> cardOrderSnapshot = loadFlashcardOrder(client);
            Map<String, List<Map<String, Object>>> groupsBeforeFailedRename = snapshotGroups();

            var orgInitial = get(client, "/api/organization");
            assertThat(orgInitial.get("folders")).extracting(n -> n.get("name").asString())
                    .containsExactlyInAnyOrder("\u00A0", "Normal Folder");
            assertThat(orgInitial.get("decks")).extracting(n -> n.get("name").asString())
                    .containsExactlyInAnyOrder("\u00A0", "Normal Deck");
            assertThat(orgInitial.get("categories")).extracting(n -> n.get("name").asString())
                    .containsExactlyInAnyOrder("\u00A0", "Normal Category");
            assertThat(orgInitial.get("assignments")).containsExactlyInAnyOrder(
                    json.readTree("{\"flashcardId\":%d,\"deckId\":%d,\"categoryIds\":[%d]}"
                            .formatted(waterId, blankDeckId, blankCategoryId)),
                    json.readTree("{\"flashcardId\":%d,\"deckId\":%d,\"categoryIds\":[%d]}"
                            .formatted(teaId, normalDeckId, normalCatId)));

            // Renaming any blank row to another blank name fails 400 VALIDATION_ERROR without mutating DB.
            for (String blankRename : List.of("\u00A0", "\u202F")) {
                assertNameValidation(putJson(client, cookie, csrf, "/api/folders/" + blankFolderId,
                        Map.of("name", blankRename)));
                assertNameValidation(putJson(client, cookie, csrf, "/api/decks/" + blankDeckId,
                        Map.of("name", blankRename, "folderId", blankFolderId)));
                assertNameValidation(putJson(client, cookie, csrf, "/api/categories/" + blankCategoryId,
                        Map.of("name", blankRename)));
            }
            assertThat(snapshotGroups()).isEqualTo(groupsBeforeFailedRename);
            assertThat(loadFullCardRow(waterId)).isEqualTo(waterSnapshot);
            assertThat(snapshotCardAssignments()).isEqualTo(cardCategoriesSnapshot);

            // Explicitly rename each blank row to a valid name -> 200, preserving IDs, links, cards, and order.
            var repairedFolder = putOk(client, cookie, csrf, "/api/folders/" + blankFolderId,
                    Map.of("name", "\u00A0Repaired Folder\uFEFF"));
            assertThat(repairedFolder.get("id").asLong()).isEqualTo(blankFolderId);
            assertThat(repairedFolder.get("name").asString()).isEqualTo("Repaired Folder");

            var repairedDeck = putOk(client, cookie, csrf, "/api/decks/" + blankDeckId,
                    Map.of("name", "\u00A0Repaired Deck\uFEFF", "folderId", blankFolderId));
            assertThat(repairedDeck.get("id").asLong()).isEqualTo(blankDeckId);
            assertThat(repairedDeck.get("name").asString()).isEqualTo("Repaired Deck");
            assertThat(repairedDeck.get("folderId").asLong()).isEqualTo(blankFolderId);

            var repairedCategory = putOk(client, cookie, csrf, "/api/categories/" + blankCategoryId,
                    Map.of("name", "\u00A0Repaired Category\uFEFF"));
            assertThat(repairedCategory.get("id").asLong()).isEqualTo(blankCategoryId);
            assertThat(repairedCategory.get("name").asString()).isEqualTo("Repaired Category");

            assertThat(loadFullCardRow(waterId)).isEqualTo(waterSnapshot);
            assertThat(loadFullCardRow(teaId)).isEqualTo(teaSnapshot);
            assertThat(snapshotCardAssignments()).isEqualTo(cardCategoriesSnapshot);
            assertThat(loadFlashcardOrder(client)).isEqualTo(cardOrderSnapshot);

            var orgRepaired = get(client, "/api/organization");
            assertThat(orgRepaired.get("folders")).extracting(n -> n.get("name").asString())
                    .containsExactlyInAnyOrder("Normal Folder", "Repaired Folder");
            assertThat(orgRepaired.get("decks")).extracting(
                    n -> n.get("id").asLong(),
                    n -> n.get("name").asString(),
                    n -> n.get("folderId").asLong())
                    .containsExactlyInAnyOrder(
                            org.assertj.core.groups.Tuple.tuple(normalDeckId, "Normal Deck", normalFolderId),
                            org.assertj.core.groups.Tuple.tuple(blankDeckId, "Repaired Deck", blankFolderId));
            assertThat(orgRepaired.get("categories")).extracting(n -> n.get("name").asString())
                    .containsExactlyInAnyOrder("Normal Category", "Repaired Category");
            assertThat(orgRepaired.get("assignments")).containsExactlyInAnyOrder(
                    json.readTree("{\"flashcardId\":%d,\"deckId\":%d,\"categoryIds\":[%d]}"
                            .formatted(waterId, blankDeckId, blankCategoryId)),
                    json.readTree("{\"flashcardId\":%d,\"deckId\":%d,\"categoryIds\":[%d]}"
                            .formatted(teaId, normalDeckId, normalCatId)));
        }
    }

    @Test
    void a43AndA44CardOrganizationMalformedPayloadRejectionAndPositiveControls() throws Exception {
        try (HttpClient client = HttpClient.newHttpClient()) {
            var csrf = csrf(client);
            String cookie = "XSRF-TOKEN=" + csrf.get("token").asString();

            var water = createCard(client, cookie, csrf, "水", "shuǐ", "water");
            var tea = createCard(client, cookie, csrf, "茶", "chá", "tea");
            long waterId = water.get("id").asLong();
            long teaId = tea.get("id").asLong();

            var hsk1 = postCreated(client, cookie, csrf, "/api/folders", Map.of("name", "HSK 1"));
            long hsk1Id = hsk1.get("id").asLong();
            long lesson1Id = postCreated(client, cookie, csrf, "/api/decks",
                    Map.of("name", "Lesson 1", "folderId", hsk1Id)).get("id").asLong();
            long lesson2Id = postCreated(client, cookie, csrf, "/api/decks",
                    Map.of("name", "Lesson 2", "folderId", hsk1Id)).get("id").asLong();
            long drinksId = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Drinks"))
                    .get("id").asLong();
            long nounsId = postCreated(client, cookie, csrf, "/api/categories", Map.of("name", "Nouns"))
                    .get("id").asLong();

            putOk(client, cookie, csrf, "/api/flashcards/" + waterId + "/organization",
                    Map.of("deckId", lesson1Id, "categoryIds", List.of(drinksId, nounsId)));

            Map<String, Object> waterSnapshot = loadFullCardRow(waterId);
            Map<String, Object> teaSnapshot = loadFullCardRow(teaId);
            List<Map<String, Object>> assignmentsSnapshot = snapshotCardAssignments();
            List<Long> orderSnapshot = loadFlashcardOrder(client);

            String orgPath = "/api/flashcards/" + waterId + "/organization";

            List<String> invalidRequestBodies = List.of(
                    "{}",
                    "{\"categoryIds\":[%d]}".formatted(drinksId),
                    "{\"deckId\":%d}".formatted(lesson2Id),
                    "{\"deckId\":null}",
                    "{\"deckId\":1.7,\"categoryIds\":[]}",
                    "{\"deckId\":1.0,\"categoryIds\":[]}",
                    "{\"deckId\":1e1,\"categoryIds\":[]}",
                    "{\"deckId\":%d,\"categoryIds\":[1.9]}".formatted(lesson2Id),
                    "{\"deckId\":%d,\"categoryIds\":[1.0]}".formatted(lesson2Id),
                    "{\"deckId\":%d,\"categoryIds\":[1e1]}".formatted(lesson2Id),
                    "{\"deckId\":\"%d\",\"categoryIds\":[]}".formatted(lesson2Id),
                    "{\"deckId\":%d,\"categoryIds\":[\"%d\"]}".formatted(lesson2Id, drinksId),
                    "{\"deckId\":true,\"categoryIds\":[]}",
                    "{\"deckId\":false,\"categoryIds\":[]}",
                    "{\"deckId\":%d,\"categoryIds\":[true]}".formatted(lesson2Id),
                    "{\"deckId\":%d,\"categoryIds\":[false]}".formatted(lesson2Id),
                    "{\"deckId\":9223372036854775808,\"categoryIds\":[]}",
                    "{\"deckId\":-9223372036854775809,\"categoryIds\":[]}",
                    "{\"deckId\":%d,\"categoryIds\":[9223372036854775808]}".formatted(lesson2Id),
                    "{\"deckId\":%d,\"categoryIds\":%d}".formatted(lesson2Id, drinksId),
                    "{\"deckId\":%d,\"deckId\":%d,\"categoryIds\":[]}".formatted(lesson1Id, lesson2Id),
                    "{\"deckId\":%d,\"categoryIds\":[],\"categoryIds\":[%d]}".formatted(lesson2Id, drinksId),
                    "{\"deckId\":%d,\"categoryIds\":[],\"extra\":1}".formatted(lesson2Id),
                    "[]",
                    "null",
                    "",
                    "{\"deckId\":null,\"categoryIds\":[]} {}");

            for (String rawBody : invalidRequestBodies) {
                var resp = putRawJson(client, cookie, csrf, orgPath, rawBody);
                assertErrorEnvelope(resp, 400, "INVALID_REQUEST", null);
                assertThat(loadFullCardRow(waterId)).isEqualTo(waterSnapshot);
                assertThat(loadFullCardRow(teaId)).isEqualTo(teaSnapshot);
                assertThat(snapshotCardAssignments()).isEqualTo(assignmentsSnapshot);
                assertThat(loadFlashcardOrder(client)).isEqualTo(orderSnapshot);
            }

            Map<String, String> validationCases = new LinkedHashMap<>();
            validationCases.put("{\"deckId\":0,\"categoryIds\":[]}", "deckId");
            validationCases.put("{\"deckId\":-1,\"categoryIds\":[]}", "deckId");
            validationCases.put("{\"deckId\":%d,\"categoryIds\":[%d,%d]}".formatted(lesson2Id, drinksId, drinksId), "categoryIds");
            validationCases.put("{\"deckId\":%d,\"categoryIds\":[null]}".formatted(lesson2Id), "categoryIds");
            validationCases.put("{\"deckId\":%d,\"categoryIds\":null}".formatted(lesson2Id), "categoryIds");
            validationCases.put("{\"deckId\":%d,\"categoryIds\":[0]}".formatted(lesson2Id), "categoryIds");
            validationCases.put("{\"deckId\":%d,\"categoryIds\":[-1]}".formatted(lesson2Id), "categoryIds");

            for (var entry : validationCases.entrySet()) {
                var resp = putRawJson(client, cookie, csrf, orgPath, entry.getKey());
                assertErrorEnvelope(resp, 400, "VALIDATION_ERROR", entry.getValue());
                assertThat(loadFullCardRow(waterId)).isEqualTo(waterSnapshot);
                assertThat(loadFullCardRow(teaId)).isEqualTo(teaSnapshot);
                assertThat(snapshotCardAssignments()).isEqualTo(assignmentsSnapshot);
                assertThat(loadFlashcardOrder(client)).isEqualTo(orderSnapshot);
            }

            // A44 positive controls: valid integer IDs, explicit unfile retaining categories, clear all.
            var movedResp = putRawJson(client, cookie, csrf, orgPath,
                    "{\"deckId\":%d,\"categoryIds\":[%d]}".formatted(lesson2Id, nounsId));
            assertThat(movedResp.statusCode()).isEqualTo(200);
            assertThat(json.readTree(movedResp.body())).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":%d,"categoryIds":[%d]}
                    """.formatted(waterId, lesson2Id, nounsId)));

            var unfiledKeepCategoriesResp = putRawJson(client, cookie, csrf, orgPath,
                    "{\"deckId\":null,\"categoryIds\":[%d]}".formatted(drinksId));
            assertThat(unfiledKeepCategoriesResp.statusCode()).isEqualTo(200);
            assertThat(json.readTree(unfiledKeepCategoriesResp.body())).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":null,"categoryIds":[%d]}
                    """.formatted(waterId, drinksId)));
            assertThat(get(client, "/api/organization").get("assignments")).containsExactly(json.readTree("""
                    {"flashcardId":%d,"deckId":null,"categoryIds":[%d]}
                    """.formatted(waterId, drinksId)));

            var clearedResp = putRawJson(client, cookie, csrf, orgPath, "{\"deckId\":null,\"categoryIds\":[]}");
            assertThat(clearedResp.statusCode()).isEqualTo(200);
            assertThat(json.readTree(clearedResp.body())).isEqualTo(json.readTree("""
                    {"flashcardId":%d,"deckId":null,"categoryIds":[]}
                    """.formatted(waterId)));
            assertThat(get(client, "/api/organization").get("assignments")).isEmpty();

            // Re-assign and verify 404 stale ref, 403 missing CSRF, and mid-replacement rollback preserve state.
            putOk(client, cookie, csrf, orgPath, Map.of("deckId", lesson1Id, "categoryIds", List.of(drinksId)));
            Map<String, Object> assignedSnapshot = loadFullCardRow(waterId);
            List<Map<String, Object>> assignedCategories = snapshotCardAssignments();

            assertMissing(putRawJson(client, cookie, csrf, "/api/flashcards/999999/organization",
                    "{\"deckId\":%d,\"categoryIds\":[%d]}".formatted(lesson1Id, drinksId)));
            assertMissing(putRawJson(client, cookie, csrf, orgPath,
                    "{\"deckId\":999999,\"categoryIds\":[%d]}".formatted(drinksId)));
            assertMissing(putRawJson(client, cookie, csrf, orgPath,
                    "{\"deckId\":%d,\"categoryIds\":[999999]}".formatted(lesson1Id)));

            var noCsrf = client.send(
                    request(orgPath).header("Content-Type", "application/json")
                            .PUT(HttpRequest.BodyPublishers.ofString("{\"deckId\":null,\"categoryIds\":[]}"))
                            .build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(noCsrf.statusCode()).isEqualTo(403);
            assertThat(json.readTree(noCsrf.body()).get("code").asString()).isEqualTo("CSRF_INVALID");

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
                var rolledBack = putRawJson(client, cookie, csrf, orgPath,
                        "{\"deckId\":%d,\"categoryIds\":[%d,%d]}".formatted(lesson2Id, nounsId, drinksId));
                assertThat(rolledBack.statusCode()).isEqualTo(500);
                assertErrorEnvelope(rolledBack, 500, "INTERNAL_ERROR", null);
            } finally {
                try (Connection conn = DriverManager.getConnection(POSTGRES.getJdbcUrl(), "flingocard_migrator", "temporary-migrator");
                        Statement stmt = conn.createStatement()) {
                    stmt.execute("DROP TRIGGER IF EXISTS trg_org_test_fail_second_category ON public.flashcard_categories");
                    stmt.execute("DROP FUNCTION IF EXISTS public.org_test_fail_on_category()");
                }
            }

            assertThat(loadFullCardRow(waterId)).isEqualTo(assignedSnapshot);
            assertThat(snapshotCardAssignments()).isEqualTo(assignedCategories);
            assertThat(loadFlashcardOrder(client)).isEqualTo(orderSnapshot);
        }
    }

    private void assertErrorEnvelope(
            HttpResponse<String> response, int expectedStatus, String expectedCode, String expectedFieldErrorKey) {
        assertThat(response.statusCode()).isEqualTo(expectedStatus);
        var error = json.readTree(response.body());
        assertThat(error.propertyNames()).containsExactlyInAnyOrder("code", "message", "fieldErrors");
        assertThat(error.get("code").asString()).isEqualTo(expectedCode);
        assertThat(error.get("message").asString()).isNotBlank();
        JsonNode fieldErrors = error.get("fieldErrors");
        assertThat(fieldErrors.isObject()).isTrue();
        if (expectedFieldErrorKey == null) {
            assertThat(fieldErrors.size()).isZero();
        } else {
            assertThat(fieldErrors.get(expectedFieldErrorKey).asString()).isNotBlank();
        }
    }

    private Map<String, Object> loadFullCardRow(long id) {
        return jdbc.queryForMap("""
                select id, term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                       sentence_translation, notes, deck_id, language_code, created_at, updated_at
                from flashcards where id = ?
                """, id);
    }

    private Map<String, List<Map<String, Object>>> snapshotGroups() {
        Map<String, List<Map<String, Object>>> snapshot = new LinkedHashMap<>();
        snapshot.put("folders", jdbc.queryForList("select id, name, comparison_key from folders order by id"));
        snapshot.put("decks", jdbc.queryForList("select id, name, comparison_key, folder_id from decks order by id"));
        snapshot.put("categories", jdbc.queryForList("select id, name, comparison_key from categories order by id"));
        return snapshot;
    }

    private List<Map<String, Object>> snapshotCardAssignments() {
        return jdbc.queryForList(
                "select flashcard_id, category_id from flashcard_categories order by flashcard_id, category_id");
    }

    private List<Long> loadFlashcardOrder(HttpClient client) throws Exception {
        List<Long> ids = new ArrayList<>();
        for (JsonNode item : get(client, "/api/flashcards").get("items")) {
            ids.add(item.get("id").asLong());
        }
        return ids;
    }

    private HttpResponse<String> putRawJson(HttpClient client, String cookie, JsonNode csrf, String path, String rawBody)
            throws Exception {
        return client.send(write(path, cookie, csrf)
                .PUT(HttpRequest.BodyPublishers.ofString(rawBody))
                .build(), HttpResponse.BodyHandlers.ofString());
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
