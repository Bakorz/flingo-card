package com.flingocard;

import com.flingocard.config.SecurityConfig;
import com.flingocard.controller.OrganizationController;
import com.flingocard.controller.SystemController;
import com.flingocard.dto.CategoryRequest;
import com.flingocard.dto.CategoryResponse;
import com.flingocard.dto.DeckRequest;
import com.flingocard.dto.DeckResponse;
import com.flingocard.dto.FlashcardAssignmentResponse;
import com.flingocard.dto.FlashcardOrganizationRequest;
import com.flingocard.dto.FolderRequest;
import com.flingocard.dto.FolderResponse;
import com.flingocard.dto.OrganizationResponse;
import com.flingocard.service.NameConflictException;
import com.flingocard.service.OrganizationService;
import com.flingocard.service.ResourceNotFoundException;
import com.flingocard.service.ValidationException;
import jakarta.servlet.http.Cookie;
import java.sql.SQLException;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.stream.Stream;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.MethodSource;
import org.junit.jupiter.params.provider.ValueSource;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.security.autoconfigure.UserDetailsServiceAutoConfiguration;
import org.springframework.boot.webmvc.test.autoconfigure.WebMvcTest;
import org.springframework.context.annotation.Import;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.HttpHeaders;
import org.springframework.http.HttpMethod;
import org.springframework.http.MediaType;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.json.JsonCompareMode;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.ResultActions;

import static org.assertj.core.api.Assertions.assertThat;
import static org.mockito.Mockito.doThrow;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.verifyNoInteractions;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.put;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.request;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.cookie;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

@WebMvcTest(
        controllers = {OrganizationController.class, SystemController.class},
        excludeAutoConfiguration = UserDetailsServiceAutoConfiguration.class)
@Import(SecurityConfig.class)
class OrganizationApiTest {
    @Autowired MockMvc mvc;
    @MockitoBean OrganizationService service;

    private Cookie bootstrap() throws Exception {
        var result = mvc.perform(get("/api/csrf"))
                .andExpect(status().isOk())
                .andReturn();
        return result.getResponse().getCookie("XSRF-TOKEN");
    }

    private ResultActions writeWithCsrf(HttpMethod method, String path, String body) throws Exception {
        var token = bootstrap();
        var builder = request(method, path).cookie(token).header("X-XSRF-TOKEN", token.getValue());
        if (body != null) {
            builder.contentType(MediaType.APPLICATION_JSON).content(body);
        }
        return mvc.perform(builder);
    }

    @Test
    void readOrganizationReturnsEmptyAndPopulatedDeterministicShape() throws Exception {
        when(service.read()).thenReturn(new OrganizationResponse(
                List.of(new FolderResponse(1L, "HSK 1")),
                List.of(new DeckResponse(10L, "Lesson 1", 1L)),
                List.of(new CategoryResponse(20L, "Drinks")),
                List.of(), "roster-version"));

        mvc.perform(get("/api/organization"))
                .andExpect(status().isOk())
                .andExpect(content().json("""
                        {
                          "folders": [{"id": 1, "name": "HSK 1"}],
                          "decks": [{"id": 10, "name": "Lesson 1", "folderId": 1}],
                          "categories": [{"id": 20, "name": "Drinks"}],
                          "assignments": [],
                          "cardSetVersion": "roster-version"
                        }
                        """, JsonCompareMode.STRICT))
                .andExpect(cookie().doesNotExist("JSESSIONID"));
    }

    @Test
    void crudEndpointsPassRawNamesWithoutPrematureTrimAndReturnExpectedStatuses() throws Exception {
        when(service.createFolder(new FolderRequest("\tHSK 1"))).thenReturn(new FolderResponse(1L, "HSK 1"));
        when(service.updateFolder(1L, new FolderRequest("HSK 2"))).thenReturn(new FolderResponse(1L, "HSK 2"));
        when(service.createDeck(new DeckRequest("Lesson 1", 1L))).thenReturn(new DeckResponse(10L, "Lesson 1", 1L));
        when(service.updateDeck(10L, new DeckRequest("Lesson 1", null))).thenReturn(new DeckResponse(10L, "Lesson 1", null));
        when(service.createCategory(new CategoryRequest("Drinks"))).thenReturn(new CategoryResponse(20L, "Drinks"));
        when(service.updateCategory(20L, new CategoryRequest("Nouns"))).thenReturn(new CategoryResponse(20L, "Nouns"));

        writeWithCsrf(HttpMethod.POST, "/api/folders", "{\"name\":\"\\tHSK 1\"}")
                .andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.LOCATION, "/api/folders/1"))
                .andExpect(content().json("{\"id\":1,\"name\":\"HSK 1\"}", JsonCompareMode.STRICT));
        verify(service).createFolder(new FolderRequest("\tHSK 1"));

        writeWithCsrf(HttpMethod.PUT, "/api/folders/1", "{\"name\":\"HSK 2\"}")
                .andExpect(status().isOk())
                .andExpect(content().json("{\"id\":1,\"name\":\"HSK 2\"}", JsonCompareMode.STRICT));

        writeWithCsrf(HttpMethod.POST, "/api/decks", "{\"name\":\"Lesson 1\",\"folderId\":1}")
                .andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.LOCATION, "/api/decks/10"))
                .andExpect(content().json("{\"id\":10,\"name\":\"Lesson 1\",\"folderId\":1}", JsonCompareMode.STRICT));

        writeWithCsrf(HttpMethod.PUT, "/api/decks/10", "{\"name\":\"Lesson 1\",\"folderId\":null}")
                .andExpect(status().isOk())
                .andExpect(content().json("{\"id\":10,\"name\":\"Lesson 1\",\"folderId\":null}", JsonCompareMode.STRICT));

        writeWithCsrf(HttpMethod.POST, "/api/categories", "{\"name\":\"Drinks\"}")
                .andExpect(status().isCreated())
                .andExpect(header().string(HttpHeaders.LOCATION, "/api/categories/20"))
                .andExpect(content().json("{\"id\":20,\"name\":\"Drinks\"}", JsonCompareMode.STRICT));

        writeWithCsrf(HttpMethod.PUT, "/api/categories/20", "{\"name\":\"Nouns\"}")
                .andExpect(status().isOk())
                .andExpect(content().json("{\"id\":20,\"name\":\"Nouns\"}", JsonCompareMode.STRICT));

        writeWithCsrf(HttpMethod.DELETE, "/api/folders/1", null).andExpect(status().isNoContent()).andExpect(content().string(""));
        writeWithCsrf(HttpMethod.DELETE, "/api/decks/10", null).andExpect(status().isNoContent()).andExpect(content().string(""));
        writeWithCsrf(HttpMethod.DELETE, "/api/categories/20", null).andExpect(status().isNoContent()).andExpect(content().string(""));
    }

    @Test
    void csrfIsRequiredForEveryGroupWriteEndpoint() throws Exception {
        for (var req : List.of(
                post("/api/folders"), put("/api/folders/1"), delete("/api/folders/1"),
                post("/api/decks"), put("/api/decks/1"), delete("/api/decks/1"),
                post("/api/categories"), put("/api/categories/1"), delete("/api/categories/1"))) {
            mvc.perform(req.contentType(MediaType.APPLICATION_JSON).content("{}"))
                    .andExpect(status().isForbidden())
                    .andExpect(jsonPath("$.code").value("CSRF_INVALID"))
                    .andExpect(jsonPath("$.fieldErrors").isEmpty());
        }
        verifyNoInteractions(service);
    }

    @ParameterizedTest
    @ValueSource(strings = {"abc", "0", "0x2a", "9223372036854775808"})
    void nonNumericZeroAndOverflowGroupIdsReturn404NotFound(String id) throws Exception {
        for (String resource : List.of("/api/folders/", "/api/decks/", "/api/categories/")) {
            writeWithCsrf(HttpMethod.PUT, resource + id, "{\"name\":\"Valid\"}")
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("NOT_FOUND"))
                    .andExpect(jsonPath("$.fieldErrors").isEmpty());
            writeWithCsrf(HttpMethod.DELETE, resource + id, null)
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("NOT_FOUND"))
                    .andExpect(jsonPath("$.fieldErrors").isEmpty());
        }
        verifyNoInteractions(service);
    }

    @Test
    void mapsValidationConflictAndSqlStateExceptionsWithoutLeakingPrivateDetails() throws Exception {
        when(service.createDeck(new DeckRequest("Unfiled", null)))
                .thenThrow(new ValidationException(Map.of("name", "Unfiled is reserved for cards without a deck.")));
        writeWithCsrf(HttpMethod.POST, "/api/decks", "{\"name\":\"Unfiled\",\"folderId\":null}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.name").value("Unfiled is reserved for cards without a deck."));

        when(service.createFolder(new FolderRequest("HSK 1")))
                .thenThrow(new NameConflictException("A folder with this name already exists."));
        writeWithCsrf(HttpMethod.POST, "/api/folders", "{\"name\":\"HSK 1\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NAME_CONFLICT"))
                .andExpect(jsonPath("$.fieldErrors.name").value("A folder with this name already exists."));

        when(service.createFolder(new FolderRequest("Race")))
                .thenThrow(new DataIntegrityViolationException("dup", new SQLException("private dup", "23505")));
        writeWithCsrf(HttpMethod.POST, "/api/folders", "{\"name\":\"Race\"}")
                .andExpect(status().isConflict())
                .andExpect(jsonPath("$.code").value("NAME_CONFLICT"))
                .andExpect(jsonPath("$.fieldErrors.name").isNotEmpty());

        when(service.createDeck(new DeckRequest("Lesson", 99L)))
                .thenThrow(new DataIntegrityViolationException("fk", new SQLException("private fk", "23503")));
        writeWithCsrf(HttpMethod.POST, "/api/decks", "{\"name\":\"Lesson\",\"folderId\":99}")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"))
                .andExpect(jsonPath("$.fieldErrors").isEmpty());

        doThrow(new DataIntegrityViolationException("trigger", new SQLException("secret trigger text", "P0001")))
                .when(service).deleteCategory(7L);
        var serverErr = writeWithCsrf(HttpMethod.DELETE, "/api/categories/7", null)
                .andExpect(status().isInternalServerError())
                .andExpect(jsonPath("$.code").value("INTERNAL_ERROR"))
                .andExpect(jsonPath("$.fieldErrors").isEmpty())
                .andReturn();
        assertThat(serverErr.getResponse().getContentAsString()).doesNotContain("secret trigger text");

        when(service.updateCategory(999L, new CategoryRequest("Drinks")))
                .thenThrow(new ResourceNotFoundException());
        writeWithCsrf(HttpMethod.PUT, "/api/categories/999", "{\"name\":\"Drinks\"}")
                .andExpect(status().isNotFound())
                .andExpect(jsonPath("$.code").value("NOT_FOUND"))
                .andExpect(jsonPath("$.fieldErrors").isEmpty());

        writeWithCsrf(HttpMethod.POST, "/api/folders", "{\"name\":\"A\",\"extra\":true}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
    }

    @Test
    void cardOrganizationEndpointRequiresCsrfValidatesIdsAndReturnsSortedOrClearedBody() throws Exception {
        mvc.perform(put("/api/flashcards/42/organization")
                .contentType(MediaType.APPLICATION_JSON)
                .content("{\"deckId\":null,\"categoryIds\":[]}"))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.code").value("CSRF_INVALID"));

        when(service.replaceFlashcardOrganization(42L, new FlashcardOrganizationRequest(10L, List.of(21L, 20L))))
                .thenReturn(new FlashcardAssignmentResponse(42L, 10L, List.of(20L, 21L)));
        writeWithCsrf(HttpMethod.PUT, "/api/flashcards/42/organization", "{\"deckId\":10,\"categoryIds\":[21,20]}")
                .andExpect(status().isOk())
                .andExpect(content().json("{\"flashcardId\":42,\"deckId\":10,\"categoryIds\":[20,21]}", JsonCompareMode.STRICT));

        when(service.replaceFlashcardOrganization(42L, new FlashcardOrganizationRequest(null, List.of())))
                .thenReturn(new FlashcardAssignmentResponse(42L, null, List.of()));
        writeWithCsrf(HttpMethod.PUT, "/api/flashcards/42/organization", "{\"deckId\":null,\"categoryIds\":[]}")
                .andExpect(status().isOk())
                .andExpect(content().json("{\"flashcardId\":42,\"deckId\":null,\"categoryIds\":[]}", JsonCompareMode.STRICT));

        for (String badId : List.of("abc", "0", "9223372036854775808")) {
            writeWithCsrf(HttpMethod.PUT, "/api/flashcards/" + badId + "/organization", "{\"deckId\":null,\"categoryIds\":[]}")
                    .andExpect(status().isNotFound())
                    .andExpect(jsonPath("$.code").value("NOT_FOUND"));
        }

        writeWithCsrf(HttpMethod.PUT, "/api/flashcards/42/organization", "{\"deckId\":null,\"categoryIds\":[],\"extra\":1}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"));
    }

    static Stream<String> malformedOrganizationPayloads() {
        return Stream.of(
                "{}",
                "{\"categoryIds\":[1]}",
                "{\"deckId\":1}",
                "{\"deckId\":null}",
                "{\"deckId\":1.7,\"categoryIds\":[]}",
                "{\"deckId\":1.0,\"categoryIds\":[]}",
                "{\"deckId\":1e1,\"categoryIds\":[]}",
                "{\"deckId\":1,\"categoryIds\":[1.9]}",
                "{\"deckId\":1,\"categoryIds\":[1.0]}",
                "{\"deckId\":1,\"categoryIds\":[1e1]}",
                "{\"deckId\":\"1\",\"categoryIds\":[]}",
                "{\"deckId\":1,\"categoryIds\":[\"1\"]}",
                "{\"deckId\":true,\"categoryIds\":[]}",
                "{\"deckId\":false,\"categoryIds\":[]}",
                "{\"deckId\":1,\"categoryIds\":[true]}",
                "{\"deckId\":1,\"categoryIds\":[false]}",
                "{\"deckId\":9223372036854775808,\"categoryIds\":[]}",
                "{\"deckId\":-9223372036854775809,\"categoryIds\":[]}",
                "{\"deckId\":1,\"categoryIds\":[9223372036854775808]}",
                "{\"deckId\":1,\"categoryIds\":1}",
                "{\"deckId\":1,\"categoryIds\":\"1\"}",
                "{\"deckId\":1,\"categoryIds\":true}",
                "{\"deckId\":1,\"categoryIds\":{}}",
                "{\"deckId\":{},\"categoryIds\":[]}",
                "{\"deckId\":[],\"categoryIds\":[]}",
                "{\"deckId\":1,\"categoryIds\":[{}]}",
                "{\"deckId\":1,\"categoryIds\":[[]]}",
                "{\"deckId\":1,\"deckId\":2,\"categoryIds\":[]}",
                "{\"deckId\":1,\"categoryIds\":[],\"categoryIds\":[2]}",
                "null",
                "[]",
                "123",
                "\"hello\"",
                "",
                "{\"deckId\":null,\"categoryIds\":[]} {}",
                "{\"deckId\":null,\"categoryIds\":[]} 1",
                "{\"deckId\":null,\"categoryIds\":[],\"extra\":1}");
    }

    @ParameterizedTest
    @MethodSource("malformedOrganizationPayloads")
    void cardOrganizationEndpointRejectsMalformedTypesMissingFieldsDuplicatesAndOverflow(String body)
            throws Exception {
        writeWithCsrf(HttpMethod.PUT, "/api/flashcards/42/organization", body)
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("INVALID_REQUEST"))
                .andExpect(jsonPath("$.fieldErrors").isMap())
                .andExpect(jsonPath("$.fieldErrors").isEmpty());
        verifyNoInteractions(service);
    }

    @Test
    void cardOrganizationEndpointForwardsNullCategoryListNullElementsAndSigned64BitBoundsToService()
            throws Exception {
        when(service.replaceFlashcardOrganization(42L, new FlashcardOrganizationRequest(1L, null)))
                .thenThrow(new ValidationException(Map.of("categoryIds", "Category IDs are required.")));
        writeWithCsrf(HttpMethod.PUT, "/api/flashcards/42/organization", "{\"deckId\":1,\"categoryIds\":null}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.categoryIds").value("Category IDs are required."));

        var listWithNull = Collections.singletonList((Long) null);
        when(service.replaceFlashcardOrganization(42L, new FlashcardOrganizationRequest(1L, listWithNull)))
                .thenThrow(new ValidationException(Map.of("categoryIds", "Choose valid categories.")));
        writeWithCsrf(HttpMethod.PUT, "/api/flashcards/42/organization", "{\"deckId\":1,\"categoryIds\":[null]}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.categoryIds").value("Choose valid categories."));

        var boundaryReq = new FlashcardOrganizationRequest(Long.MAX_VALUE, List.of(Long.MIN_VALUE));
        when(service.replaceFlashcardOrganization(42L, boundaryReq))
                .thenThrow(new ValidationException(Map.of("categoryIds", "Choose valid categories.")));
        writeWithCsrf(
                HttpMethod.PUT,
                "/api/flashcards/42/organization",
                "{\"deckId\":9223372036854775807,\"categoryIds\":[-9223372036854775808]}")
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.code").value("VALIDATION_ERROR"))
                .andExpect(jsonPath("$.fieldErrors.categoryIds").value("Choose valid categories."));
        verify(service).replaceFlashcardOrganization(42L, boundaryReq);
    }
}
