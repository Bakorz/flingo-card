package com.flingocard.controller;

import com.flingocard.dto.ApiError;
import com.flingocard.service.AiException;
import com.flingocard.service.FlashcardNotFoundException;
import com.flingocard.service.NameConflictException;
import com.flingocard.service.ResourceNotFoundException;
import com.flingocard.service.ValidationException;
import jakarta.servlet.http.HttpServletRequest;
import java.sql.SQLException;
import java.util.LinkedHashMap;
import java.util.Map;
import org.springframework.dao.DataAccessResourceFailureException;
import org.springframework.dao.DataIntegrityViolationException;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.HttpStatusCode;
import org.springframework.http.ResponseEntity;
import org.springframework.http.converter.HttpMessageNotReadableException;
import org.springframework.transaction.CannotCreateTransactionException;
import org.springframework.web.ErrorResponse;
import org.springframework.web.bind.MethodArgumentNotValidException;
import org.springframework.web.bind.annotation.ExceptionHandler;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestControllerAdvice;
import org.springframework.web.servlet.NoHandlerFoundException;

@RestControllerAdvice
public class ApiExceptionHandler {
    @ExceptionHandler(AiException.class)
    ResponseEntity<ApiError> aiFailure(AiException failure) {
        return ResponseEntity.status(failure.status())
                .cacheControl(CacheControl.noStore())
                .body(new ApiError(failure.code(), failure.getMessage()));
    }

    @ExceptionHandler(MethodArgumentNotValidException.class)
    ResponseEntity<ApiError> validation(MethodArgumentNotValidException failure, HttpServletRequest request) {
        Map<String, String> fields = new LinkedHashMap<>();
        failure.getBindingResult().getFieldErrors().forEach(error ->
                fields.putIfAbsent(error.getField(), error.getDefaultMessage()));
        return errorResponse(HttpStatus.BAD_REQUEST,
                new ApiError("VALIDATION_ERROR", "Check the highlighted fields.", fields), request);
    }

    @ExceptionHandler(ValidationException.class)
    ResponseEntity<ApiError> domainValidation(ValidationException failure, HttpServletRequest request) {
        return errorResponse(HttpStatus.BAD_REQUEST,
                new ApiError("VALIDATION_ERROR", "Check the highlighted fields.", failure.fieldErrors()), request);
    }

    @ExceptionHandler(NameConflictException.class)
    ResponseEntity<ApiError> nameConflict(NameConflictException failure, HttpServletRequest request) {
        return errorResponse(HttpStatus.CONFLICT,
                new ApiError("NAME_CONFLICT", "That name is already in use.", Map.of("name", failure.fieldMessage())),
                request);
    }

    @ExceptionHandler(DataIntegrityViolationException.class)
    ResponseEntity<ApiError> dataIntegrityViolation(
            DataIntegrityViolationException failure, HttpServletRequest request) {
        String sqlState = findSqlState(failure);
        if ("23505".equals(sqlState)) {
            return errorResponse(HttpStatus.CONFLICT,
                    new ApiError("NAME_CONFLICT", "That name is already in use.",
                            Map.of("name", "That name is already in use.")),
                    request);
        }
        if ("23503".equals(sqlState)) {
            return errorResponse(HttpStatus.NOT_FOUND,
                    new ApiError("NOT_FOUND", "The requested resource was not found."), request);
        }
        return errorResponse(HttpStatus.INTERNAL_SERVER_ERROR,
                new ApiError("INTERNAL_ERROR", "Something went wrong. Please try again."), request);
    }

    @ExceptionHandler(HttpMessageNotReadableException.class)
    ResponseEntity<ApiError> invalidRequest(HttpServletRequest request) {
        return errorResponse(HttpStatus.BAD_REQUEST,
                new ApiError("INVALID_REQUEST", "The request body could not be read."), request);
    }

    @ExceptionHandler({NoHandlerFoundException.class, FlashcardNotFoundException.class, ResourceNotFoundException.class})
    @ResponseStatus(HttpStatus.NOT_FOUND)
    ApiError notFound() {
        return new ApiError("NOT_FOUND", "The requested resource was not found.");
    }

    @ExceptionHandler({CannotCreateTransactionException.class, DataAccessResourceFailureException.class})
    @ResponseStatus(HttpStatus.SERVICE_UNAVAILABLE)
    ApiError databaseUnavailable() {
        return new ApiError("DATABASE_UNAVAILABLE", "The database is unavailable. Please try again.");
    }

    @ExceptionHandler(Exception.class)
    ResponseEntity<ApiError> otherFailure(Exception failure, HttpServletRequest request) {
        if (failure instanceof ErrorResponse error && error.getStatusCode().is4xxClientError()) {
            ResponseEntity.BodyBuilder builder = ResponseEntity.status(error.getStatusCode())
                    .headers(error.getHeaders());
            if (isAiEndpoint(request)) {
                builder.cacheControl(CacheControl.noStore());
            }
            return builder.body(new ApiError("INVALID_REQUEST", "The request could not be processed."));
        }
        return errorResponse(HttpStatus.INTERNAL_SERVER_ERROR,
                new ApiError("INTERNAL_ERROR", "Something went wrong. Please try again."), request);
    }

    private static ResponseEntity<ApiError> errorResponse(
            HttpStatusCode status, ApiError body, HttpServletRequest request) {
        ResponseEntity.BodyBuilder builder = ResponseEntity.status(status);
        if (isAiEndpoint(request)) {
            builder.cacheControl(CacheControl.noStore());
        }
        return builder.body(body);
    }

    private static String findSqlState(Throwable failure) {
        Throwable cursor = failure;
        int depth = 0;
        while (cursor != null && depth++ < 32) {
            if (cursor instanceof SQLException sqlEx && sqlEx.getSQLState() != null) {
                return sqlEx.getSQLState();
            }
            cursor = cursor.getCause();
        }
        return null;
    }

    private static boolean isAiEndpoint(HttpServletRequest request) {
        String uri = request.getRequestURI();
        return uri != null && (uri.equals("/api/ai") || uri.startsWith("/api/ai/"));
    }
}
