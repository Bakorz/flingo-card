package com.flingocard.repository;

import com.flingocard.model.Folder;
import java.util.List;
import java.util.Optional;
import org.springframework.data.repository.Repository;

public interface FolderRepository extends Repository<Folder, Long> {
    Folder saveAndFlush(Folder folder);

    Optional<Folder> findById(Long id);

    boolean existsById(Long id);

    void delete(Folder folder);

    boolean existsByComparisonKey(String comparisonKey);

    boolean existsByComparisonKeyAndIdNot(String comparisonKey, Long id);

    List<Folder> findAllByOrderByComparisonKeyAscIdAsc();
}
