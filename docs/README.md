# FlingoCard — Planning documentation

**Latest shipped: [Sprint 3.1 — Organization stabilization](Sprint.md#sprint-31-verification).** [Sprint 1](Sprint.md#sprint-1-record) shipped manual CRUD, search, and Study. [Sprint 2](Sprint.md#sprint-2-record) added optional AI draft review and atomic batch saving. [Sprint 2.1](Sprint.md#flingocard--sprint-21-stabilization) hardened explicit batch saving, strict receipts, and complete-response timeouts. [Sprint 3](Sprint.md#sprint-3-verification) added one-level folders, single-deck membership, reusable categories, `/organize`, inline card organization, and group-scoped Browse and Study offline; Sprint 3.1 hardens Unicode blank group names and legacy-equivalent conflicts, strict assignment request validation, and compatible post-save collection and Study refreshes. See the [project README](../README.md) to run and test the shipped app.

## Review Sprint 3.1 stabilization

[Independent validation on merged main](Sprint.md#sprint-31-baseline) reopened A32, A35, and A36 despite the passing Sprint 3 suites. The first Sprint 3.1 pass fixed those probes; [a second independent validation](Sprint.md#follow-up-after-independent-validation) then found a legacy padded-name conflict gap and a concurrent-refresh snapshot mismatch. Sprint 3.1 now rejects equivalent legacy names without rewriting rows, and reconciles mismatched card and organization snapshots with one bounded read-only refresh.

1. Review the [backlog](Sprint.md#sprint-31-backlog), [follow-up fixes](Sprint.md#follow-up-after-independent-validation), and [two-day schedule](Sprint.md#sprint-31-schedule).
2. Check [learner recovery](Design.md#sprint-31-recovery-and-refresh) and the [technical contract](Architecture.md#sprint-31-stabilization-contract).
3. Use [A41–A51](Sprint.md#sprint-31-acceptance-checks), the [release gates](Sprint.md#sprint-31-release-gates), and [Sprint 3.1 verification](Sprint.md#sprint-31-verification).

## Review Sprint 3

1. Start with the [learner stories](PRD.md#sprint-3-stories), [five-day schedule](Sprint.md#sprint-3-schedule), and [demo](Sprint.md#sprint-3-demo).
2. Review the [organization and scoped Study screens](Design.md#sprint-3-organization-and-scoped-study) and [migration and API contract](Architecture.md#sprint-3-organization-contract).
3. Use [A31–A40](Sprint.md#sprint-3-acceptance-checks), the [definition of done](Sprint.md#sprint-3-definition-of-done), and the [Sprint 3 verification record](Sprint.md#sprint-3-verification).

## Review the Sprint 2.1 stabilization

1. Review the [three defects and fixes](Sprint.md#stabilization-backlog): accidental saves from Enter, uncertain batch responses, and timeouts after headers.
2. Follow the [three-day schedule](Sprint.md#stabilization-schedule) and the recorded [verification results](Sprint.md#sprint-21-verification). Checks used `fake-ai`, loopback HTTP fixtures, and disposable PostgreSQL only.
3. Read [A23–A30](Sprint.md#stabilization-acceptance-checks) and the [release checks](Sprint.md#stabilization-definition-of-done). Sprint 2's one-time live check is complete; do not repeat it without new authorization.

## Existing local stack

- **Frontend (`frontend/`):** React, TypeScript, Vite (`127.0.0.1:5173`), `react-router-dom`, and Bootstrap 5 CSS-only (plus local styles). Proxies `/api` requests to the backend during local development.
- **Backend (`backend/`):** Java 21, Maven wrapper, Spring Boot REST API (`127.0.0.1:8080`), Jakarta Bean Validation, Spring Security (stateless Cookie CSRF), Spring Data JPA/Hibernate, Flyway migrations (`V1`–`V3`), and Testcontainers (`postgres:17`).
- **Storage:** PostgreSQL 17 in Docker Compose (`127.0.0.1:5432`) hosting only the local development database (`flingocard`).

## Planning documents

| Document | Focus |
| --- | --- |
| [PRD.md](PRD.md) | Learner goals, seven field rules, shipped stories, [Sprint 2 outcomes](PRD.md#sprint-2-stories), and [Sprint 3 stories](PRD.md#sprint-3-stories). |
| [Design.md](Design.md) | Screen layouts, [draft review](Design.md#sprint-2-draft-review), [organization and scoped Study](Design.md#sprint-3-organization-and-scoped-study), [recovery and refresh](Design.md#sprint-31-recovery-and-refresh), accessibility, and [Blue Hour Lemon](Design.md#blue-hour-lemon). |
| [Architecture.md](Architecture.md) | Current API and storage, including the [generation and batch contracts](Architecture.md#sprint-2-contract), [Sprint 3 organization contract](Architecture.md#sprint-3-organization-contract), and [Sprint 3.1 stabilization contract](Architecture.md#sprint-31-stabilization-contract). |
| [Sprint.md](Sprint.md) | [Sprint 3.1 stabilization](Sprint.md#sprint-31-verification) record, reopened checks, and Sprint 1 through Sprint 3 release history. |
| [Agents.md](Agents.md) | Contributor rules for provider access, test isolation, Sprint 3 guardrails, and handoff. |
