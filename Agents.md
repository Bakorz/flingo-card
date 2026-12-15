# FlingoCard — Guide for coding agents and contributors

Work inside the FlingoCard project. The initial deliverable is a plan, not an app scaffold. Check the files that actually exist before running build commands, and do not start implementation on a documentation-only request.

## Before changing anything

1. Read the [PRD](PRD.md) for learner outcomes and scope, then the [sprint plan](Sprint.md) for the story ID, priority, and acceptance checks.
2. For screen behavior, follow [Design](Design.md). For persistence, routes, and project structure, follow [Architecture](Architecture.md).
3. Inspect the relevant implementation and uncommitted changes. Keep unrelated files and other projects untouched. Extend an existing implementation rather than generating a replacement over it.
4. Work on the requested story only. If two documents disagree on a learner-visible behavior, surface the conflict before implementing an incompatible change. Update the affected documents together when the owner changes scope.

## Sprint 1 boundaries

- Build for one local learner, one Mandarin collection, and an English interface. Use **FlingoCard** in the UI and `com.flingocard` for Java packages.
- Prioritize US-01 through US-06. Search is next. Shuffle and extra shortcuts are optional, not release blockers. Keyboard operation of core controls is required.
- No AI calls, provider SDKs, accounts, deck management, scoring, or study-history tables. Do not add controls that advertise unavailable features.
- Keep the application local. Do not open a public port, publish private vocabulary, commit credentials, seed the real database with examples, or reset a learner's data to make tests pass.

## Implementation conventions

- Use Java 21, Spring Boot MVC, Thymeleaf, Spring Data JPA, MySQL 8, and Maven. Prefer straightforward code over new frameworks or speculative abstractions.
- Keep HTTP binding and view selection in controllers, validation rules on the form, transactional writes in the service, and ordered reads in the repository. Use constructor injection. Do not bind incoming requests directly to the database entity.
- Keep the six editable fields consistent across the form, service, persistence, and tests. The server owns IDs, language, and timestamps. A missing edit target must never become a new card.
- Preserve Unicode end to end. Verify `学习`, `xuéxí`, and `lǜ` after a save and reload. Never strip tones from the value being stored just to make search easier.
- Render vocabulary as escaped plain text. Use POST and CSRF protection for writes. Keep session navigation in the browser and leave the database unchanged when flipping or shuffling.
- Reuse the same form for creating and editing. Give controls visible names, preserve focus, and check empty, single-card, and multi-card states. A hidden answer must not be announced early.

## Run and verify after scaffolding

Run the following from the project root **only after** the Maven wrapper, build configuration, database schema, and test configuration exist. Use the wrapper for reproducible builds.

| Task | Unix-like shell | Windows PowerShell |
| --- | --- | --- |
| Confirm the JDK | `java -version` | `java -version` |
| Run tests | `./mvnw test` | `.\mvnw.cmd test` |
| Run all configured checks | `./mvnw verify` | `.\mvnw.cmd verify` |
| Start locally | `./mvnw spring-boot:run` | `.\mvnw.cmd spring-boot:run` |

Use the environment variables in [Architecture](Architecture.md) for the local database. Verify that automated tests target a separate disposable database before running them. Check that integration tests actually ran before claiming that a build verified MySQL behavior. For documentation-only work, check spelling of project and file names, local links, story IDs, and consistency instead of requiring Java tooling.

## Handoff checklist

- Report the story addressed, what changed for the learner, and which checks passed or were skipped. Explain any blocker without exposing credentials.
- Add a regression test when fixing a bug. For UI changes, exercise the affected flow with keyboard and pointer at phone and desktop widths.
- Update [Sprint](Sprint.md) only for work verified against its acceptance criteria. Do not mark a story complete because a route or button exists.
- Keep this guide named `Agents.md` with the requested capitalization. If a tool does not discover it automatically, point the tool to it explicitly.
