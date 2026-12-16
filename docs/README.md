# FlingoCard — Planning documentation

**Current: [Sprint 2.1 stabilization](Sprint.md).** [Sprint 1](Sprint.md#sprint-1-record) shipped manual CRUD, search, and Study. [Sprint 2](Sprint.md#sprint-2-record) added optional AI draft review and atomic batch saving. Sprint 2.1 now protects explicit saving, validates batch receipts, and classifies complete-response timeouts. See the [project README](../README.md) to run and test the app.

## Review the Sprint 2.1 stabilization

1. Review the [three defects and fixes](Sprint.md#stabilization-backlog): accidental saves from Enter, uncertain batch responses, and timeouts after headers.
2. Follow the [three-day schedule](Sprint.md#stabilization-schedule) and the recorded [verification results](Sprint.md#sprint-21-verification). Checks used `fake-ai`, loopback HTTP fixtures, and disposable PostgreSQL only.
3. Read [A23–A30](Sprint.md#stabilization-acceptance-checks) and the [release checks](Sprint.md#stabilization-definition-of-done). Sprint 2's one-time live check is complete; do not repeat it without new authorization.

## Existing local stack

- **Frontend (`frontend/`):** React, TypeScript, Vite (`127.0.0.1:5173`), `react-router-dom`, and Bootstrap 5 CSS-only (plus local styles). Proxies `/api` requests to the backend during local development.
- **Backend (`backend/`):** Java 21, Maven wrapper, Spring Boot REST API (`127.0.0.1:8080`), Jakarta Bean Validation, Spring Security (stateless Cookie CSRF), Spring Data JPA/Hibernate, Flyway migrations, and Testcontainers (`postgres:17`).
- **Storage:** PostgreSQL 17 in Docker Compose (`127.0.0.1:5432`) hosting only the local development database (`flingocard`).

## Planning documents

| Document | Focus |
| --- | --- |
| [PRD.md](PRD.md) | Learner goals, seven field rules, shipped stories, and [Sprint 2 outcomes](PRD.md#sprint-2-stories). |
| [Design.md](Design.md) | Screen layouts, [draft review](Design.md#sprint-2-draft-review), accessibility, and [Blue Hour Lemon](Design.md#blue-hour-lemon). |
| [Architecture.md](Architecture.md) | Current API and storage, including the [generation and batch contracts](Architecture.md#sprint-2-contract). |
| [Sprint.md](Sprint.md) | Sprint 2.1 results and acceptance checks, plus Sprint 1 and Sprint 2 verification history. |
| [Agents.md](Agents.md) | Contributor rules for provider access, test isolation, implementation, and handoff. |
