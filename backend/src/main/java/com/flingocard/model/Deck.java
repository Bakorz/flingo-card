package com.flingocard.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "decks")
public class Deck {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, columnDefinition = "text")
    private String name;

    @Column(name = "comparison_key", nullable = false, unique = true, columnDefinition = "text")
    private String comparisonKey;

    @Column(name = "folder_id")
    private Long folderId;

    protected Deck() {
        // JPA
    }

    public Deck(String name, String comparisonKey, Long folderId) {
        this.name = name;
        this.comparisonKey = comparisonKey;
        this.folderId = folderId;
    }

    public void update(String name, String comparisonKey, Long folderId) {
        this.name = name;
        this.comparisonKey = comparisonKey;
        this.folderId = folderId;
    }

    public Long getId() {
        return id;
    }

    public String getName() {
        return name;
    }

    public String getComparisonKey() {
        return comparisonKey;
    }

    public Long getFolderId() {
        return folderId;
    }
}
