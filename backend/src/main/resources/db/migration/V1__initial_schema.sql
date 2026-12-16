-- The migrator's default table grants must not expose Flyway metadata.
REVOKE ALL ON TABLE public.flyway_schema_history FROM flingocard_app;

CREATE TABLE public.flashcards (
    id                   BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    term                 VARCHAR(255) NOT NULL,
    pronunciation        VARCHAR(255) NOT NULL,
    meaning              VARCHAR(255) NOT NULL,
    example_sentence     TEXT,
    sentence_translation TEXT,
    notes                TEXT,
    language_code        VARCHAR(15) NOT NULL,
    created_at           TIMESTAMPTZ NOT NULL,
    updated_at           TIMESTAMPTZ NOT NULL
);
