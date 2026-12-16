package com.flingocard.repository;

import com.flingocard.model.Category;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.NativeQuery;
import org.springframework.data.repository.Repository;

public interface CategoryRepository extends Repository<Category, Long> {
    Category saveAndFlush(Category category);

    Optional<Category> findById(Long id);

    boolean existsById(Long id);

    void delete(Category category);

    @NativeQuery("""
            SELECT EXISTS (SELECT 1 FROM categories
                WHERE btrim(comparison_key, ?2) = ?1 AND id IS DISTINCT FROM ?3)
            """)
    boolean hasNameConflict(String comparisonKey, String boundaryWhitespace, Long excludedId);

    List<Category> findAllByOrderByComparisonKeyAscIdAsc();
}
