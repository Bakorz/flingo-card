package com.flingocard;

import com.flingocard.config.SecurityConfig;
import com.flingocard.controller.AiController;
import com.flingocard.controller.SystemController;
import com.flingocard.dto.AiStatusResponse;
import com.flingocard.dto.DraftFlashcard;
import com.flingocard.dto.GenerateDraftsRequest;
import com.flingocard.dto.GenerateDraftsResponse;
import com.flingocard.service.AiException;
import com.flingocard.service.AiGenerationService;
import jakarta.servlet.http.Cookie;
import java.util.List;
import java.util.Locale;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.Arguments;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.http.HttpHeaders;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.containsString;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(
        controllers = {AiController.class, SystemController.class},
        excludeAutoConfiguration = UserDetailsServiceAutoConfiguration.class)
@Import(SecurityConfig.class)
class AiApiTest {
    @Autowired MockMvc mvc;
    @MockitoBean AiGenerationService service;

    @Test
    void statusWhenDisabledReturnsExactEnvelopeWithNoStoreAndNoSession() throws Exception {
        when(service.status()).thenReturn(AiStatusResponse.disabled());

        var result = mvc.perform(get("/api/ai/status"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().json("{\"enabled\":false}", JsonCompareMode.STRICT))
                .andExpect(jsonPath("$.provider").doesNotExist())
                .andExpect(jsonPath("$.notice").doesNotExist())
                .andExpect(jsonPath("$.maxPromptLength").doesNotExist())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verify(service).status();
    }

    @Test
    void statusWhenEnabledReturnsProviderNoticeAndPromptLimitWithNoStore() throws Exception {
        when(service.status()).thenReturn(AiStatusResponse.enabled(
                AiGenerationService.PROVIDER_NAME,
                AiGenerationService.APPROVED_NOTICE,
                500));

        var result = mvc.perform(get("/api/ai/status"))
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.enabled").value(true))
                .andExpect(jsonPath("$.provider").value("DeepSeek"))
                .andExpect(jsonPath("$.notice").value(AiGenerationService.APPROVED_NOTICE))
                .andExpect(jsonPath("$.maxPromptLength").value(500))
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verify(service).status();
    }

    @Test
    void generateEnforcesCsrfCookieAndHeaderWithNoStore() throws Exception {
        Cookie token = bootstrap();
        for (var request : List.of(
                post("/api/ai/generate"),
                post("/api/ai/generate").cookie(token),
                post("/api/ai/generate").header("X-XSRF-TOKEN", token.getValue()),
                post("/api/ai/generate").cookie(token).header("X-XSRF-TOKEN", "wrong"))) {
            assertError(
                    mvc.perform(request.contentType(MediaType.APPLICATION_JSON).content("{\"prompt\":\"tea\"}")),
                    403,
                    "CSRF_INVALID");
        }
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @MethodSource("invalidPromptBodies")
    void invalidPromptsReturnValidationErrorWithoutCallingService(String body) throws Exception {
        var result = postGenerate(body)
                .andExpect(status().isBadRequest())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors.prompt").isNotEmpty())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verifyNoInteractions(service);
    }

    @Test
    void generateTrimsPaddedMaxLengthPromptAndReturnsStrictSevenDraftFields() throws Exception {
        String maxPrompt = "a".repeat(500);
        GenerateDraftsRequest expectedRequest = new GenerateDraftsRequest(maxPrompt);
        GenerateDraftsResponse response = new GenerateDraftsResponse(List.of(
                new DraftFlashcard(
                        "菜单",
                        "càidān",
                        "menu",
                        "请给我菜单。",
                        "Qǐng gěi wǒ càidān.",
                        "Please give me the menu.",
                        null),
                new DraftFlashcard("茶", "chá", "tea", null, null, null, null)));
        when(service.generate(expectedRequest)).thenReturn(response);

        String expectedJson = """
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
                      "meaning": "tea",
                      "exampleSentence": null,
                      "exampleSentencePinyin": null,
                      "sentenceTranslation": null,
                      "notes": null
                    }
                  ]
                }""";

        var result = postGenerate("{\"prompt\":\"  " + maxPrompt + "  \"}")
                .andExpect(status().isOk())
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(content().json(expectedJson, JsonCompareMode.STRICT))
                .andExpect(jsonPath("$.drafts[0].id").doesNotExist())
                .andExpect(jsonPath("$.drafts[0].languageCode").doesNotExist())
                .andExpect(jsonPath("$.drafts[0].createdAt").doesNotExist())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        verify(service).generate(expectedRequest);
    }

    @ParameterizedTest
    @ValueSource(strings = {"", "{", "{}{}", "[]", "{\"prompt\":\"tea\",\"model\":\"other\"}"})
    void malformedJsonOrUnknownFieldReturnsInvalidRequestWithoutCallingService(String body) throws Exception {
        assertError(postGenerate(body), 400, "INVALID_REQUEST");
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @MethodSource("aiExceptionMappings")
    void aiExceptionsMapToSafeNoStoreErrorResponses(
            AiException failure, int expectedStatus, String expectedCode) throws Exception {
        when(service.generate(any(GenerateDraftsRequest.class))).thenThrow(failure);

        assertError(postGenerate("{\"prompt\":\"tea\"}"), expectedStatus, expectedCode);
    }

    @Test
    void unexpectedServiceErrorReturnsSafeInternalErrorWithNoStore() throws Exception {
        when(service.generate(any(GenerateDraftsRequest.class)))
                .thenThrow(new IllegalStateException("database API key 401 402 balance trace exception"));

        assertError(postGenerate("{\"prompt\":\"tea\"}"), 500, "INTERNAL_ERROR");
    }

    private static Stream<String> invalidPromptBodies() {
        return Stream.of(
                "{\"prompt\":\"\"}",
                "{\"prompt\":\"  \\t\\n\u3000  \"}",
                "{}",
                "{\"prompt\":null}",
                "{\"prompt\":\"" + "a".repeat(501) + "\"}",
                "{\"prompt\":\"" + "学".repeat(501) + "\"}");
    }

    private static Stream<Arguments> aiExceptionMappings() {
        return Stream.of(
                Arguments.of(AiException.rateLimited(), 429, "AI_RATE_LIMITED"),
                Arguments.of(AiException.invalidResponse(), 502, "AI_INVALID_RESPONSE"),
                Arguments.of(AiException.unavailable(), 503, "AI_UNAVAILABLE"),
                Arguments.of(AiException.timeout(), 504, "AI_TIMEOUT"));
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

    private ResultActions postGenerate(String body) throws Exception {
        Cookie token = bootstrap();
        return mvc.perform(post("/api/ai/generate")
                .cookie(token)
                .header("X-XSRF-TOKEN", token.getValue())
                .contentType(MediaType.APPLICATION_JSON)
                .content(body));
    }

    private void assertError(ResultActions response, int statusCode, String code) throws Exception {
        var result = response.andExpect(status().is(statusCode))
                .andExpect(header().string(HttpHeaders.CACHE_CONTROL, containsString("no-store")))
                .andExpect(content().contentTypeCompatibleWith(MediaType.APPLICATION_JSON))
                .andExpect(jsonPath("$.code").value(code))
                .andExpect(jsonPath("$.message").isNotEmpty())
                .andExpect(jsonPath("$.fieldErrors").isMap())
                .andExpect(jsonPath("$.fieldErrors").isEmpty())
                .andExpect(cookie().doesNotExist("JSESSIONID"))
                .andReturn();

        assertThat(result.getRequest().getSession(false)).isNull();
        String lowerBody = result.getResponse().getContentAsString().toLowerCase(Locale.ROOT);
        assertThat(lowerBody)
                .doesNotContain("database", "api key", "401", "402", "balance", "trace", "exception");
    }
}
