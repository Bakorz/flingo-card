package com.flingocard.repository;

import com.flingocard.model.Folder;
import java.util.List;
import java.util.Optional;
import org.springframework.data.jpa.repository.NativeQuery;
import org.springframework.data.repository.Repository;

public interface FolderRepository extends Repository<Folder, Long> {
    Folder saveAndFlush(Folder folder);

    Optional<Folder> findById(Long id);

    boolean existsById(Long id);

    void delete(Folder folder);

    @NativeQuery("""
            SELECT EXISTS (SELECT 1 FROM folders
                WHERE btrim(comparison_key, ?2) = ?1 AND id IS DISTINCT FROM ?3)
            """)
    boolean hasNameConflict(String comparisonKey, String boundaryWhitespace, Long excludedId);

    List<Folder> findAllByOrderByComparisonKeyAscIdAsc();
}
