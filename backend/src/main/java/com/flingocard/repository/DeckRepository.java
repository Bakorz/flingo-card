package com.flingocard.repository;

import com.flingocard.model.Deck;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.NativeQuery;
import org.springframework.data.repository.Repository;

public interface DeckRepository extends Repository<Deck, Long> {
    Deck saveAndFlush(Deck deck);

    Optional<Deck> findById(Long id);

    boolean existsById(Long id);

    void delete(Deck deck);

    @NativeQuery("""
            SELECT EXISTS (SELECT 1 FROM decks
                WHERE btrim(comparison_key, ?2) = ?1 AND id IS DISTINCT FROM ?3)
            """)
    boolean hasNameConflict(String comparisonKey, String boundaryWhitespace, Long excludedId);

    List<Deck> findAllByOrderByComparisonKeyAscIdAsc();
}
