package com.flingocard.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;

@Entity
@Table(name = "categories")
public class Category {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false, columnDefinition = "text")
    private String name;

    @Column(name = "comparison_key", nullable = false, unique = true, columnDefinition = "text")
    private String comparisonKey;

    protected Category() {
        // JPA
    }

    public Category(String name, String comparisonKey) {
        this.name = name;
        this.comparisonKey = comparisonKey;
    }

    public void rename(String name, String comparisonKey) {
        this.name = name;
        this.comparisonKey = comparisonKey;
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
}
