package com.flingocard.controller;

import com.flingocard.dto.AiStatusResponse;
import com.flingocard.dto.GenerateDraftsRequest;
import com.flingocard.dto.GenerateDraftsResponse;
import com.flingocard.service.AiGenerationService;
import jakarta.validation.Valid;
import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/ai")
public class AiController {
    private final AiGenerationService service;

    public AiController(AiGenerationService service) {
        this.service = service;
    }

    @GetMapping("/status")
    public ResponseEntity<AiStatusResponse> status() {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.status());
    }

    @PostMapping("/generate")
    public ResponseEntity<GenerateDraftsResponse> generate(@Valid @RequestBody GenerateDraftsRequest request) {
        return ResponseEntity.ok().cacheControl(CacheControl.noStore()).body(service.generate(request));
    }
}
