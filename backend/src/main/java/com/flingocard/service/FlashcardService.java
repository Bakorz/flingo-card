package com.flingocard.service;

import com.flingocard.dto.FlashcardList;
import com.flingocard.dto.FlashcardRequest;
import com.flingocard.dto.FlashcardResponse;
import com.flingocard.model.Flashcard;
import com.flingocard.repository.FlashcardRepository;
import java.text.Normalizer;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

@Service
public class FlashcardService {
    private static final Pattern COMBINING_MARKS = Pattern.compile("\\p{M}+");

    private final FlashcardRepository repository;

    public FlashcardService(FlashcardRepository repository) {
        this.repository = repository;
    }

    @Transactional
    public FlashcardResponse create(FlashcardRequest request) {
        return FlashcardResponse.from(repository.save(toEntity(request)));
    }

    @Transactional
    public List<FlashcardResponse> createBatch(List<FlashcardRequest> requests) {
        List<FlashcardResponse> created = new ArrayList<>(requests.size());
        for (FlashcardRequest request : requests) {
            created.add(FlashcardResponse.from(repository.save(toEntity(request))));
        }
        return List.copyOf(created);
    }

    private static Flashcard toEntity(FlashcardRequest request) {
        return new Flashcard(request.term(), request.pronunciation(), request.meaning(),
                request.exampleSentence(), request.exampleSentencePinyin(), request.sentenceTranslation(), request.notes());
    }

    @Transactional(readOnly = true)
    public FlashcardResponse detail(long id) {
        return FlashcardResponse.from(requireCard(id));
    }

    @Transactional
    public FlashcardResponse replace(long id, FlashcardRequest request) {
        Flashcard card = requireCard(id);
        card.replaceContent(request.term(), request.pronunciation(), request.meaning(),
                request.exampleSentence(), request.exampleSentencePinyin(), request.sentenceTranslation(), request.notes());
        return FlashcardResponse.from(card);
    }

    @Transactional
    public void delete(long id) {
        repository.delete(requireCard(id));
    }

    private Flashcard requireCard(long id) {
        return repository.findById(id).orElseThrow(FlashcardNotFoundException::new);
    }

    @Transactional(readOnly = true)
    public FlashcardList list(String query) {
        List<Flashcard> cards = repository.findAllByOrderByCreatedAtDescIdDesc();
        String trimmed = query == null ? "" : query.strip();
        var matches = cards.stream();
        if (!trimmed.isEmpty()) {
            String needle = foldForSearch(trimmed);
            // A nonblank query consisting only of marks must not become a match-all substring.
            matches = matches.filter(card -> !needle.isEmpty() && (
                    foldForSearch(card.getTerm()).contains(needle)
                    || foldForSearch(card.getPronunciation()).contains(needle)
                    || foldForSearch(card.getMeaning()).contains(needle)));
        }
        return new FlashcardList(matches.map(FlashcardResponse::from).toList(), cards.size(),
                CardSetVersion.of(cards.stream().mapToLong(Flashcard::getId)));
    }

    private static String foldForSearch(String value) {
        String decomposed = Normalizer.normalize(value.toLowerCase(Locale.ROOT), Normalizer.Form.NFD);
        return COMBINING_MARKS.matcher(decomposed).replaceAll("");
    }
}
