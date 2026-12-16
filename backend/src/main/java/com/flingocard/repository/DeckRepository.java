package com.flingocard.repository;

import com.flingocard.model.Deck;
import java.util.List;
import java.util.Optional;
import org.springframework.data.repository.Repository;

public interface DeckRepository extends Repository<Deck, Long> {
    Deck saveAndFlush(Deck deck);

    Optional<Deck> findById(Long id);

    boolean existsById(Long id);

    void delete(Deck deck);

    boolean existsByComparisonKey(String comparisonKey);

    boolean existsByComparisonKeyAndIdNot(String comparisonKey, Long id);

    List<Deck> findAllByOrderByComparisonKeyAscIdAsc();
}
