package com.flingocard.repository;

import com.flingocard.model.Category;
import java.util.List;
import java.util.Optional;
import org.springframework.data.repository.Repository;

public interface CategoryRepository extends Repository<Category, Long> {
    Category saveAndFlush(Category category);

    Optional<Category> findById(Long id);

    boolean existsById(Long id);

    void delete(Category category);

    boolean existsByComparisonKey(String comparisonKey);

    boolean existsByComparisonKeyAndIdNot(String comparisonKey, Long id);

    List<Category> findAllByOrderByComparisonKeyAscIdAsc();
}
