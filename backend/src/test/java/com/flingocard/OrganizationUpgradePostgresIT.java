package com.flingocard;

import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.sql.Connection;
import java.sql.DriverManager;
import java.sql.SQLException;
import java.sql.Statement;
import java.sql.Timestamp;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import org.flywaydb.core.Flyway;
import org.junit.jupiter.api.Test;
import org.springframework.boot.WebApplicationType;
import org.springframework.boot.builder.SpringApplicationBuilder;
import org.springframework.context.ConfigurableApplicationContext;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.jdbc.datasource.DriverManagerDataSource;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.postgresql.PostgreSQLContainer;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

@Testcontainers
class OrganizationUpgradePostgresIT {
    @Container
    static final PostgreSQLContainer POSTGRES = new PostgreSQLContainer("postgres:17")
            .withDatabaseName("flingocard_upgrade_it")
            .withInitScript("postgres-roles.sql");

    @Test
    void populatedV2UpgradeToV3PreservesCardsOrderAndEnforcesOwnershipPrivilegesAndChecks() throws Exception {
        String jdbcUrl = POSTGRES.getJdbcUrl();

        // 1. Migrate only to V2 as flingocard_migrator.
        var v2Result = Flyway.configure()
                .dataSource(jdbcUrl, "flingocard_migrator", "temporary-migrator")
                .locations("classpath:db/migration")
                .target("2")
                .load()
                .migrate();
        assertThat(v2Result.migrationsExecuted).isEqualTo(2);

        JdbcTemplate appJdbc = new JdbcTemplate(new DriverManagerDataSource(
                jdbcUrl, "flingocard_app", "temporary-runtime"));

        assertThat(appJdbc.queryForList(
                "select tablename from pg_tables where schemaname = 'public' order by tablename",
                String.class)).containsExactly("flashcards", "flyway_schema_history");

        // 2. Insert populated Unicode cards as flingocard_app before V3 exists.
        Instant t1 = Instant.parse("2026-12-01T09:00:00Z");
        Instant t2 = Instant.parse("2026-12-01T10:00:00Z");
        appJdbc.update("""
                INSERT INTO public.flashcards
                  (term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                   sentence_translation, notes, language_code, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                "学习", "xuéxí", "to study", "我每天学习中文。", "Wǒ měitiān xuéxí Zhōngwén.",
                "I study Chinese every day.", "Core verb", "zh-Hans", Timestamp.from(t1), Timestamp.from(t1));
        appJdbc.update("""
                INSERT INTO public.flashcards
                  (term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                   sentence_translation, notes, language_code, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                "水", "shuǐ", "water", null, null, null, null, "zh-Hans", Timestamp.from(t2), Timestamp.from(t2));
        // Share t2 with 水 to verify id DESC tie-breaker order survives upgrade.
        appJdbc.update("""
                INSERT INTO public.flashcards
                  (term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                   sentence_translation, notes, language_code, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                "绿", "lǜ", "green", null, null, null, "Tone with ü", "zh-Hans", Timestamp.from(t2), Timestamp.from(t2));
        appJdbc.update("""
                INSERT INTO public.flashcards
                  (term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                   sentence_translation, notes, language_code, created_at, updated_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                "茶", "chá", "tea", null, null, null, null, "zh-Hans", Timestamp.from(t1), Timestamp.from(t1));

        List<Map<String, Object>> v2Snapshot = appJdbc.queryForList("""
                SELECT id, term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                       sentence_translation, notes, language_code, created_at, updated_at
                FROM public.flashcards
                ORDER BY created_at DESC, id DESC
                """);
        assertThat(v2Snapshot).hasSize(4);
        assertThat(v2Snapshot.stream().map(row -> row.get("term"))).containsExactly("绿", "水", "茶", "学习");

        // 3. Upgrade populated database from V2 to V3 as flingocard_migrator.
        var v3Result = Flyway.configure()
                .dataSource(jdbcUrl, "flingocard_migrator", "temporary-migrator")
                .locations("classpath:db/migration")
                .load()
                .migrate();
        assertThat(v3Result.migrationsExecuted).isEqualTo(1);
        assertThat(v3Result.targetSchemaVersion).isEqualTo("3");

        // 4. Verify schema inventory, migrator ownership, and runtime privileges across all six tables.
        List<String> expectedTables = List.of(
                "categories",
                "decks",
                "flashcard_categories",
                "flashcards",
                "flyway_schema_history",
                "folders");
        assertThat(appJdbc.queryForList(
                "select tablename from pg_tables where schemaname = 'public' order by tablename",
                String.class)).containsExactlyElementsOf(expectedTables);
        assertThat(appJdbc.queryForList(
                "select tableowner from pg_tables where schemaname = 'public' order by tablename",
                String.class)).hasSize(6).containsOnly("flingocard_migrator");
        assertThat(appJdbc.queryForObject("select has_schema_privilege('public', 'CREATE')", Boolean.class)).isFalse();
        assertThat(appJdbc.queryForObject(
                "select has_table_privilege('public.flyway_schema_history', 'SELECT,INSERT,UPDATE,DELETE')",
                Boolean.class)).isFalse();
        for (String appTable : List.of("categories", "decks", "flashcard_categories", "flashcards", "folders")) {
            for (String privilege : List.of("SELECT", "INSERT", "UPDATE", "DELETE")) {
                assertThat(appJdbc.queryForObject(
                        "select has_table_privilege(?, ?)",
                        Boolean.class,
                        "public." + appTable,
                        privilege)).isTrue();
            }
        }

        // 5. Verify existing cards preserved verbatim and start unfiled with no categories or groups.
        List<Map<String, Object>> v3Snapshot = appJdbc.queryForList("""
                SELECT id, term, pronunciation, meaning, example_sentence, example_sentence_pinyin,
                       sentence_translation, notes, language_code, created_at, updated_at
                FROM public.flashcards
                ORDER BY created_at DESC, id DESC
                """);
        assertThat(v3Snapshot).isEqualTo(v2Snapshot);
        assertThat(appJdbc.queryForObject("select count(*) from public.flashcards where deck_id is not null", Long.class))
                .isZero();
        assertThat(appJdbc.queryForObject("select count(*) from public.flashcard_categories", Long.class)).isZero();
        assertThat(appJdbc.queryForObject("select count(*) from public.folders", Long.class)).isZero();
        assertThat(appJdbc.queryForObject("select count(*) from public.decks", Long.class)).isZero();
        assertThat(appJdbc.queryForObject("select count(*) from public.categories", Long.class)).isZero();

        // 6. Verify V3 DB CHECK constraints reject blank names and reserved 'unfiled' deck key.
        assertCheckViolation(() -> appJdbc.update(
                "INSERT INTO public.folders (name, comparison_key) VALUES ('   ', 'blank')"));
        assertCheckViolation(() -> appJdbc.update(
                "INSERT INTO public.decks (name, comparison_key) VALUES ('Unfiled', 'unfiled')"));
        assertCheckViolation(() -> appJdbc.update(
                "INSERT INTO public.categories (name, comparison_key) VALUES ('valid', '  ')"));

        // Verify upgraded schema passes Spring Boot Hibernate validation & API reads match.
        try (ConfigurableApplicationContext context = new SpringApplicationBuilder(FlingoCardApplication.class)
                .web(WebApplicationType.SERVLET)
                .run(
                        "--server.port=0",
                        "--spring.datasource.url=" + jdbcUrl,
                        "--spring.datasource.username=flingocard_app",
                        "--spring.datasource.password=temporary-runtime",
                        "--spring.flyway.url=" + jdbcUrl,
                        "--spring.flyway.user=flingocard_migrator",
                        "--spring.flyway.password=temporary-migrator",
                        "--flingocard.ai.enabled=false");
                HttpClient client = HttpClient.newHttpClient()) {
            String port = context.getEnvironment().getProperty("local.server.port");
            ObjectMapper json = context.getBean(ObjectMapper.class);

            var cardsResp = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/flashcards")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(cardsResp.statusCode()).isEqualTo(200);
            JsonNode cardsBody = json.readTree(cardsResp.body());
            assertThat(cardsBody.get("total").asInt()).isEqualTo(4);
            assertThat(cardsBody.get("items").get(0).get("term").asString()).isEqualTo("绿");
            assertThat(cardsBody.get("items").get(1).get("term").asString()).isEqualTo("水");
            assertThat(cardsBody.get("items").get(2).get("term").asString()).isEqualTo("茶");
            assertThat(cardsBody.get("items").get(3).get("term").asString()).isEqualTo("学习");

            var orgResp = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/organization")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(orgResp.statusCode()).isEqualTo(200);
            String roster = cardsBody.path("cardSetVersion").asString();
            assertThat(roster).matches("[0-9a-f]{64}");
            assertThat(json.readTree(orgResp.body())).isEqualTo(json.readTree("""
                    {"folders":[],"decks":[],"categories":[],"assignments":[],"cardSetVersion":"%s"}
                    """.formatted(roster)));

            var search = client.send(
                    HttpRequest.newBuilder(URI.create("http://127.0.0.1:" + port + "/api/flashcards?q=shui")).GET().build(),
                    HttpResponse.BodyHandlers.ofString());
            assertThat(search.statusCode()).isEqualTo(200);
            JsonNode searchBody = json.readTree(search.body());
            assertThat(searchBody.path("items").size()).isEqualTo(1);
            assertThat(searchBody.path("cardSetVersion").asString()).isEqualTo(roster);
        }

        // Verify trigger creation remains impossible for flingocard_app.
        try (Connection conn = DriverManager.getConnection(jdbcUrl, "flingocard_app", "temporary-runtime");
                Statement stmt = conn.createStatement()) {
            assertThatThrownBy(() -> stmt.execute("CREATE TABLE public.unauthorized_table (id INT)"))
                    .isInstanceOf(SQLException.class);
        }
    }

    private static void assertCheckViolation(Runnable action) {
        assertThatThrownBy(action::run)
                .isInstanceOf(DataIntegrityViolationException.class)
                .satisfies(error -> {
                    Throwable cause = error;
                    String sqlState = null;
                    while (cause != null) {
                        if (cause instanceof SQLException sqlEx) {
                            sqlState = sqlEx.getSQLState();
                            break;
                        }
                        cause = cause.getCause();
                    }
                    assertThat(sqlState).isEqualTo("23514");
                });
    }
}
