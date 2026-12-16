CREATE TABLE public.folders (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name           TEXT NOT NULL CHECK (btrim(name) <> ''),
    comparison_key TEXT NOT NULL UNIQUE CHECK (btrim(comparison_key) <> '')
);

CREATE TABLE public.decks (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name           TEXT NOT NULL CHECK (btrim(name) <> ''),
    comparison_key TEXT NOT NULL UNIQUE CHECK (btrim(comparison_key) <> '' AND comparison_key <> 'unfiled'),
    folder_id      BIGINT REFERENCES public.folders (id) ON DELETE SET NULL
);

CREATE TABLE public.categories (
    id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    name           TEXT NOT NULL CHECK (btrim(name) <> ''),
    comparison_key TEXT NOT NULL UNIQUE CHECK (btrim(comparison_key) <> '')
);

ALTER TABLE public.flashcards
    ADD COLUMN deck_id BIGINT REFERENCES public.decks (id) ON DELETE SET NULL;

CREATE TABLE public.flashcard_categories (
    flashcard_id BIGINT NOT NULL REFERENCES public.flashcards (id) ON DELETE CASCADE,
    category_id  BIGINT NOT NULL REFERENCES public.categories (id) ON DELETE CASCADE,
    PRIMARY KEY (flashcard_id, category_id)
);

CREATE INDEX idx_decks_folder_id ON public.decks (folder_id);
CREATE INDEX idx_flashcards_deck_id ON public.flashcards (deck_id);
CREATE INDEX idx_flashcard_categories_category_flashcard ON public.flashcard_categories (category_id, flashcard_id);
