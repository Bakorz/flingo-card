package com.flingocard.repository;

import com.flingocard.model.Flashcard;
import java.util.List;
import java.util.Optional;
import org.springframework.data.repository.Repository;

public interface FlashcardRepository extends Repository<Flashcard, Long> {
    Flashcard save(Flashcard flashcard);

    Optional<Flashcard> findById(Long id);

    void delete(Flashcard flashcard);

    List<Flashcard> findAllByOrderByCreatedAtDescIdDesc();
}
