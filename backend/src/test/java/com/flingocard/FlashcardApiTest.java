package com.flingocard;

import com.flingocard.config.SecurityConfig;
import com.flingocard.controller.FlashcardController;
import com.flingocard.controller.SystemController;
import com.flingocard.dto.FlashcardList;
import com.flingocard.dto.FlashcardRequest;
import com.flingocard.dto.FlashcardResponse;
import com.flingocard.service.FlashcardService;
import jakarta.servlet.http.Cookie;
import java.time.Instant;
import java.util.List;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.transaction.CannotCreateTransactionException;
import tools.jackson.databind.JsonNode;
import tools.jackson.databind.ObjectMapper;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

@WebMvcTest(
        controllers = {FlashcardController.class, SystemController.class},
        excludeAutoConfiguration = UserDetailsServiceAutoConfiguration.class)
@Import(SecurityConfig.class)
class FlashcardApiTest {
    @Autowired MockMvc mvc;
    @Autowired ObjectMapper json;
    @MockitoBean FlashcardService service;

    @Test
    void healthIsIndependentOfDatabaseAndSession() throws Exception {
        var result = mvc.perform(get("/api/health"))
                .andExpect(status().isOk())
                .andExpect(content().json("{\"status\":\"ok\"}"))
                .andExpect(header().doesNotExist(HttpHeaders.SET_COOKIE))
                .andReturn();
        assertThat(result.getRequest().getSession(false)).isNull();
        verifyNoInteractions(service);
    }

    private Cookie bootstrap() throws Exception {
        var result = mvc.perform(get("/api/csrf"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(jsonPath("$.headerName").value("X-XSRF-TOKEN"))
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();
        var cookie = result.getResponse().getCookie("XSRF-TOKEN");
        assertThat(cookie).isNotNull();
        assertThat(cookie.getPath()).isEqualTo("/");
        assertThat(cookie.getAttribute("SameSite")).isEqualTo("Lax");
        assertThat(cookie.isHttpOnly()).isFalse();
        assertThat(cookie.getValue()).isNotBlank();
        jsonPath("$.token").value(cookie.getValue()).match(result);
        assertThat(result.getRequest().getSession(false)).isNull();
        return cookie;
    }

    private ResultActions postCard(String body) throws Exception {
        return writeCard(HttpMethod.POST, "/api/flashcards", body);
    }

    private ResultActions writeCard(HttpMethod method, String path, String body) throws Exception {
        var token = bootstrap();
        var write = request(method, path).cookie(token).header("X-XSRF-TOKEN", token.getValue());
        if (body != null) {
            write.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mvc.perform(write);
    }

    @Test
    void bootstrapUsesRawCookieAndAcceptsItWithoutASession() throws Exception {
        var request = new FlashcardRequest("学习", "xuéxí", "to study", "我每天学习中文。",
                "Wǒ měitiān xuéxí Zhōngwén.", null, "two  spaces");
        var created = new FlashcardResponse(42L, "学习", "xuéxí", "to study", "我每天学习中文。",
                "Wǒ měitiān xuéxí Zhōngwén.", null, "two  spaces", "zh-Hans", Instant.EPOCH, Instant.EPOCH);
        when(service.create(request)).thenReturn(created);
        var result = postCard("""
                {"term":"　学习　","pronunciation":" xuéxí  ","meaning":"  to study ",
                 "exampleSentence":" 我每天学习中文。  ","exampleSentencePinyin":" Wǒ měitiān xuéxí Zhōngwén. ",
                 "sentenceTranslation":"   ","notes":"  two  spaces "}
                """)
                .andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.LOCATION, "/api/flashcards/42"))
                .andExpect(jsonPath("$.term").value("学习"))
                .andExpect(jsonPath("$.pronunciation").value("xuéxí"))
                .andExpect(jsonPath("$.exampleSentencePinyin").value("Wǒ měitiān xuéxí Zhōngwén."))
                .andExpect(jsonPath("$.languageCode").value("zh-Hans"))
                .andExpect(jsonPath("$.createdAt").value("1970-01-01T00:00:00Z"))
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();
        assertThat(result.getRequest().getSession(false)).isNull();
        verify(service).create(request);
    }

    @Test
    void missingCookieOrMissingOrIncorrectHeaderCannotWrite() throws Exception {
        var token = bootstrap();
        for (var request : List.of(
                post("/api/flashcards"),
                post("/api/flashcards").cookie(token),
                post("/api/flashcards").header("X-XSRF-TOKEN", token.getValue()),
                post("/api/flashcards").cookie(token).header("X-XSRF-TOKEN", "wrong"),
                put("/api/flashcards/42"),
                put("/api/flashcards/42").cookie(token),
                put("/api/flashcards/42").header("X-XSRF-TOKEN", token.getValue()),
                put("/api/flashcards/42").cookie(token).header("X-XSRF-TOKEN", "wrong"),
                delete("/api/flashcards/42"),
                delete("/api/flashcards/42").cookie(token),
                delete("/api/flashcards/42").header("X-XSRF-TOKEN", token.getValue()),
                delete("/api/flashcards/42").cookie(token).header("X-XSRF-TOKEN", "wrong"))) {
            assertError(mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content("{}")),
                    403, "CSRF_INVALID");
        }
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(strings = {"POST", "PUT"})
    void invalidFieldsReturnEveryProblemWithoutSaving(String method) throws Exception {
        String path = method.equals("POST") ? "/api/flashcards" : "/api/flashcards/42";
        writeCard(HttpMethod.valueOf(method), path, """
                {"term":"　 ","meaning":"%s","exampleSentence":"%s","exampleSentencePinyin":"%s",
                 "sentenceTranslation":"%s","notes":"%s"}
                """.formatted("a".repeat(256), "b".repeat(1001), "x".repeat(2001), "c".repeat(1001), "d".repeat(2001)))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.term").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.pronunciation").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.meaning").value(containsString("255")))
                .andExpect(jsonPath("$.fieldErrors.exampleSentence").value(containsString("1000")))
                .andExpect(jsonPath("$.fieldErrors.exampleSentencePinyin").value(containsString("2000")))
                .andExpect(jsonPath("$.fieldErrors.sentenceTranslation").value(containsString("1000")))
                .andExpect(jsonPath("$.fieldErrors.notes").value(containsString("2000")));
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{", "{}{}", "[]", "{\"id\":1}", "{\"languageCode\":\"en\"}"})
    void unreadableOrUnexpectedFieldsAreRejected(String body) throws Exception {
        assertError(postCard(body), 400, "INVALID_REQUEST");
        assertError(writeCard(HttpMethod.PUT, "/api/flashcards/42", body), 400, "INVALID_REQUEST");
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "0x2a", "9223372036854775808"})
    void invalidCardIdsUseTheNotFoundEnvelope(String id) throws Exception {
        String path = "/api/flashcards/" + id;
        assertError(mvc.perform(get(path)), 404, "NOT_FOUND");
        assertError(writeCard(HttpMethod.PUT, path, """
                {"term":"学习","pronunciation":"xuéxí","meaning":"to study"}
                """), 404, "NOT_FOUND");
        assertError(writeCard(HttpMethod.DELETE, path, null), 404, "NOT_FOUND");
        verifyNoInteractions(service);
    }

    @Test
    void searchBindsTheLiteralQueryAndReturnsTheCollectionCountWithoutCsrf() throws Exception {
        String query = "　学 %_, lǜ　";
        var card = new FlashcardResponse(42L, "学习", "xuéxí", "to study %_, lǜ", null,
                null, null, null, "zh-Hans", Instant.EPOCH, Instant.EPOCH);
        when(service.list(query)).thenReturn(new FlashcardList(List.of(card), 3, "roster-version"));

        mvc.perform(get("/api/flashcards").queryParam("q", query))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.cardSetVersion").value("roster-version"))
                .andExpect(jsonPath("$.total").value(3))
                .andExpect(jsonPath("$.items.length()").value(1))
                .andExpect(jsonPath("$.items[0].meaning").value("to study %_, lǜ"));
        verify(service).list(query);
    }

    @Test
    void databaseAndUnexpectedFailuresUseSafeSeparateErrors() throws Exception {
        when(service.list(null)).thenThrow(new CannotCreateTransactionException("private-detail"))
                .thenThrow(new IllegalStateException("private-detail"));
        assertError(mvc.perform(get("/api/flashcards")), 503, "DATABASE_UNAVAILABLE");
        assertError(mvc.perform(get("/api/flashcards")), 500, "INTERNAL_ERROR");
    }

    private void assertError(ResultActions response, int statusCode, String code) throws Exception {
        var result = response.andExpect(status().is(statusCode))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value(code))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors").isMap())
                .andExpect(jsonPath("$.fieldErrors").isEmpty())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();
        assertThat(result.getResponse().getContentAsString()).doesNotContain("private-detail", "trace", "exception");
    }

    @Test
    void batchCreateSingleCardNormalizesFieldsAndReturnsMetadataWithoutSession() throws Exception {
        var expectedRequest = new FlashcardRequest("学习", "xuéxí", "to study", "我每天学习中文。",
                "Wǒ měitiān xuéxí Zhōngwén.", null, "two  spaces");
        var created = new FlashcardResponse(42L, "学习", "xuéxí", "to study", "我每天学习中文。",
                "Wǒ měitiān xuéxí Zhōngwén.", null, "two  spaces", "zh-Hans", Instant.EPOCH, Instant.EPOCH);
        when(service.createBatch(List.of(expectedRequest))).thenReturn(List.of(created));

        var result = postBatch("""
                {"items":[
                  {"term":"　学习　","pronunciation":" xuéxí  ","meaning":"  to study ",
                   "exampleSentence":" 我每天学习中文。  ","exampleSentencePinyin":" Wǒ měitiān xuéxí Zhōngwén. ",
                   "sentenceTranslation":"   ","notes":"  two  spaces "}
                ]}
                """)
                .andExpect(status().isCreated())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().json("""
                        {"items":[
                          {
                            "id": 42,
                            "term": "学习",
                            "pronunciation": "xuéxí",
                            "meaning": "to study",
                            "exampleSentence": "我每天学习中文。",
                            "exampleSentencePinyin": "Wǒ měitiān xuéxí Zhōngwén.",
                            "sentenceTranslation": null,
                            "notes": "two  spaces",
                            "languageCode": "zh-Hans",
                            "createdAt": "1970-01-01T00:00:00Z",
                            "updatedAt": "1970-01-01T00:00:00Z"
                          }
                        ]}
                        """, JsonCompareMode.STRICT))
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verify(service).createBatch(List.of(expectedRequest));
    }

    @Test
    void batchCreateFiveCardsPreservesOrderAndMetadataWithoutSession() throws Exception {
        var expectedRequests = List.of(
                new FlashcardRequest("菜单", "càidān", "menu", "请给我菜单。",
                        "Qǐng gěi wǒ càidān.", "Please give me the menu.", null),
                new FlashcardRequest("茶", "chá", "tea", null, null, null, null),
                new FlashcardRequest("米饭", "mǐfàn", "cooked rice", null, null, null, "Common staple"),
                new FlashcardRequest("绿", "lǜ", "green", null, null, null, null),
                new FlashcardRequest("水", "shuǐ", "water", null, null, null, null));
        var created = List.of(
                new FlashcardResponse(1L, "菜单", "càidān", "menu", "请给我菜单。",
                        "Qǐng gěi wǒ càidān.", "Please give me the menu.", null,
                        "zh-Hans", Instant.EPOCH, Instant.EPOCH),
                new FlashcardResponse(2L, "茶", "chá", "tea", null, null, null, null,
                        "zh-Hans", Instant.EPOCH.plusSeconds(1), Instant.EPOCH.plusSeconds(1)),
                new FlashcardResponse(3L, "米饭", "mǐfàn", "cooked rice", null, null, null, "Common staple",
                        "zh-Hans", Instant.EPOCH.plusSeconds(2), Instant.EPOCH.plusSeconds(2)),
                new FlashcardResponse(4L, "绿", "lǜ", "green", null, null, null, null,
                        "zh-Hans", Instant.EPOCH.plusSeconds(3), Instant.EPOCH.plusSeconds(3)),
                new FlashcardResponse(5L, "水", "shuǐ", "water", null, null, null, null,
                        "zh-Hans", Instant.EPOCH.plusSeconds(4), Instant.EPOCH.plusSeconds(4)));
        when(service.createBatch(expectedRequests)).thenReturn(created);

        var result = postBatch("""
                {"items":[
                  {"term":" 菜单 ","pronunciation":" càidān ","meaning":" menu ",
                   "exampleSentence":" 请给我菜单。 ","exampleSentencePinyin":" Qǐng gěi wǒ càidān. ",
                   "sentenceTranslation":" Please give me the menu. ","notes":"  \u3000 "},
                  {"term":"茶","pronunciation":"chá","meaning":"tea"},
                  {"term":" 米饭 ","pronunciation":" mǐfàn ","meaning":" cooked rice ",
                   "exampleSentence":"  ","exampleSentencePinyin":"\\t",
                   "sentenceTranslation":"\u3000","notes":" Common staple "},
                  {"term":"绿","pronunciation":"lǜ","meaning":"green"},
                  {"term":"水","pronunciation":"shuǐ","meaning":"water"}
                ]}
                """)
                .andExpect(status().isCreated())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().json("""
                        {"items":[
                          {
                            "id": 1, "term": "菜单", "pronunciation": "càidān", "meaning": "menu",
                            "exampleSentence": "请给我菜单。", "exampleSentencePinyin": "Qǐng gěi wǒ càidān.",
                            "sentenceTranslation": "Please give me the menu.", "notes": null,
                            "languageCode": "zh-Hans",
                            "createdAt": "1970-01-01T00:00:00Z", "updatedAt": "1970-01-01T00:00:00Z"
                          },
                          {
                            "id": 2, "term": "茶", "pronunciation": "chá", "meaning": "tea",
                            "exampleSentence": null, "exampleSentencePinyin": null,
                            "sentenceTranslation": null, "notes": null,
                            "languageCode": "zh-Hans",
                            "createdAt": "1970-01-01T00:00:01Z", "updatedAt": "1970-01-01T00:00:01Z"
                          },
                          {
                            "id": 3, "term": "米饭", "pronunciation": "mǐfàn", "meaning": "cooked rice",
                            "exampleSentence": null, "exampleSentencePinyin": null,
                            "sentenceTranslation": null, "notes": "Common staple",
                            "languageCode": "zh-Hans",
                            "createdAt": "1970-01-01T00:00:02Z", "updatedAt": "1970-01-01T00:00:02Z"
                          },
                          {
                            "id": 4, "term": "绿", "pronunciation": "lǜ", "meaning": "green",
                            "exampleSentence": null, "exampleSentencePinyin": null,
                            "sentenceTranslation": null, "notes": null,
                            "languageCode": "zh-Hans",
                            "createdAt": "1970-01-01T00:00:03Z", "updatedAt": "1970-01-01T00:00:03Z"
                          },
                          {
                            "id": 5, "term": "水", "pronunciation": "shuǐ", "meaning": "water",
                            "exampleSentence": null, "exampleSentencePinyin": null,
                            "sentenceTranslation": null, "notes": null,
                            "languageCode": "zh-Hans",
                            "createdAt": "1970-01-01T00:00:04Z", "updatedAt": "1970-01-01T00:00:04Z"
                          }
                        ]}
                        """, JsonCompareMode.STRICT))
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verify(service).createBatch(expectedRequests);
    }

    @Test
    void batchRequiresCsrfCookieAndMatchingHeader() throws Exception {
        var token = bootstrap();
        String body = "{\"items\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}]}";
        for (var request : List.of(
                post("/api/flashcards/batch"),
                post("/api/flashcards/batch").cookie(token),
                post("/api/flashcards/batch").header("X-XSRF-TOKEN", token.getValue()),
                post("/api/flashcards/batch").cookie(token).header("X-XSRF-TOKEN", "wrong"))) {
            assertError(mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content(body)),
                    403, "CSRF_INVALID");
        }
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @MethodSource("invalidBatchListBodies")
    void batchRejectsMissingNullEmptyOrOversizedItemsList(String body) throws Exception {
        var result = postBatch(body)
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.items").isNotEmpty())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verifyNoInteractions(service);
    }

    @Test
    void batchRejectsNullElementInsideItems() throws Exception {
        var result = postBatch("""
                {"items":[{"term":"水","pronunciation":"shuǐ","meaning":"water"},null]}
                """)
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['items[1]']").isNotEmpty())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        JsonNode fieldErrors = json.readTree(result.getResponse().getContentAsString()).get("fieldErrors");
        assertThat(fieldErrors.propertyNames()).containsExactly("items[1]");
        verifyNoInteractions(service);
    }

    @Test
    void batchReportsIndexedFieldErrorsOnlyForInvalidItem() throws Exception {
        var result = postBatch("""
                {"items":[
                  {"term":"水","pronunciation":"shuǐ","meaning":"water"},
                  {"term":"茶","pronunciation":"  \\t\u3000 ","meaning":"tea","notes":"%s"}
                ]}
                """.formatted("n".repeat(2001)))
                .andExpect(status().isBadRequest())
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['items[1].pronunciation']").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors['items[1].notes']").value(containsString("2000")))
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        JsonNode fieldErrors = json.readTree(result.getResponse().getContentAsString()).get("fieldErrors");
        assertThat(fieldErrors.propertyNames())
                .noneMatch(key -> key.startsWith("items[0]"))
                .containsExactlyInAnyOrder("items[1].pronunciation", "items[1].notes");
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(strings = {
            "",
            "{",
            "[]{}",
            "{\"items\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}],\"extra\":1}",
            "{\"items\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"id\":1}]}",
            "{\"items\":[{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\",\"languageCode\":\"en\"}]}"
    })
    void batchRejectsMalformedJsonAndUnexpectedFields(String body) throws Exception {
        assertError(postBatch(body), 400, "INVALID_REQUEST");
        verifyNoInteractions(service);
    }

    private ResultActions postBatch(String body) throws Exception {
        return writeCard(HttpMethod.POST, "/api/flashcards/batch", body);
    }

    private static Stream<String> invalidBatchListBodies() {
        String validCard = "{\"term\":\"水\",\"pronunciation\":\"shuǐ\",\"meaning\":\"water\"}";
        return Stream.of(
                "{}",
                "{\"items\":null}",
                "{\"items\":[]}",
                "{\"items\":[" + String.join(",", List.of(
                        validCard, validCard, validCard, validCard, validCard, validCard)) + "]}");
    }
}
