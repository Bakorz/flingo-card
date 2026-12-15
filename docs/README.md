# FlingoCard — Planning documentation

**Status:** Sprint 1 planned; implementation has not started.

FlingoCard is a local-first Mandarin Chinese flashcard application for an English-speaking beginner. A learner turns words from a lesson into personal flashcards, reviews Hanzi prompts before revealing Pinyin and English meanings, and edits or removes cards in one local collection.

## Locked Sprint 1 stack

- **Frontend (`frontend/`):** React, TypeScript, Vite (`127.0.0.1:5173`), `react-router-dom`, and Bootstrap 5 CSS-only (plus local styles). Proxies `/api` requests to the backend during local development.
- **Backend (`backend/`):** Java 21, Maven wrapper, Spring Boot REST API (`127.0.0.1:8080`), Jakarta Bean Validation, Spring Security (stateless Cookie CSRF), Spring Data JPA/Hibernate, Flyway migrations, and Testcontainers (`postgres:17`).
- **Storage:** PostgreSQL 17 in Docker Compose (`127.0.0.1:5432`) hosting only the local development database (`flingocard`).

## Planning documents

| Document | Focus |
| --- | --- |
| [PRD.md](PRD.md) | Product goals, release boundaries, field rules, and user stories (`US-01`–`US-09`). |
| [Design.md](Design.md) | Screen layouts, interaction behavior, error/empty states, and accessibility rules. |
| [Architecture.md](Architecture.md) | System boundaries, routes, REST and `ApiError` contracts, Cookie CSRF, Flyway schema, and Testcontainers setup. |
| [Sprint.md](Sprint.md) | Sprint 1 backlog, Day 1–7 implementation order, acceptance matrix (`A1`–`A11`), and definition of done. |
| [Agents.md](Agents.md) | Working agreements, implementation conventions, and verification commands for coding agents and contributors. |

A root `README.md` with project startup instructions will be added when application implementation begins.
