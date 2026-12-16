package com.flingocard.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import java.time.temporal.ChronoUnit;

@Entity
@Table(name = "flashcards")
public class Flashcard {
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    @Column(nullable = false)
    private String term;

    @Column(nullable = false)
    private String pronunciation;

    @Column(nullable = false)
    private String meaning;

    @Column(columnDefinition = "text")
    private String exampleSentence;

    @Column(columnDefinition = "text")
    private String exampleSentencePinyin;

    @Column(columnDefinition = "text")
    private String sentenceTranslation;

    @Column(columnDefinition = "text")
    private String notes;

    @Column(nullable = false, length = 15, updatable = false)
    private String languageCode;

    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;

    @Column(name = "deck_id", insertable = false, updatable = false)
    private Long deckId;

    protected Flashcard() {
        // JPA
    }

    public Flashcard(String term, String pronunciation, String meaning,
                     String exampleSentence, String exampleSentencePinyin, String sentenceTranslation, String notes) {
        replaceContent(term, pronunciation, meaning, exampleSentence, exampleSentencePinyin, sentenceTranslation, notes);
        this.languageCode = "zh-Hans";
        this.createdAt = this.updatedAt;
    }

    public void replaceContent(String term, String pronunciation, String meaning,
                               String exampleSentence, String exampleSentencePinyin, String sentenceTranslation, String notes) {
        this.term = term;
        this.pronunciation = pronunciation;
        this.meaning = meaning;
        this.exampleSentence = exampleSentence;
        this.exampleSentencePinyin = exampleSentencePinyin;
        this.sentenceTranslation = sentenceTranslation;
        this.notes = notes;
        // Match PostgreSQL's timestamp precision on both writes and re-reads.
        this.updatedAt = Instant.now().truncatedTo(ChronoUnit.MICROS);
    }

    public Long getId() { return id; }
    public String getTerm() { return term; }
    public String getPronunciation() { return pronunciation; }
    public String getMeaning() { return meaning; }
    public String getExampleSentence() { return exampleSentence; }
    public String getExampleSentencePinyin() { return exampleSentencePinyin; }
    public String getSentenceTranslation() { return sentenceTranslation; }
    public String getNotes() { return notes; }
    public String getLanguageCode() { return languageCode; }
    public Instant getCreatedAt() { return createdAt; }
    public Instant getUpdatedAt() { return updatedAt; }
}
