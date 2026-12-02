# Agent Guidelines — Casesmith

## Strict TDD Workflow (Red -> Green -> Refactor)

Follow Test-Driven Development for every new feature, behavior change, or bug fix:

1. **Red**: Write a failing unit or integration test first that specifies the expected behavior (or reproduces the bug). Run the test and confirm it fails for the expected reason.
2. **Green**: Write the minimum production code needed to make the test pass.
3. **Refactor**: Clean up duplication or structure while keeping all tests green.

Never write production logic for a new behavior or bug fix without a failing test first (pure refactors or comments/docs changes exempt, though existing tests must still pass before and after).

## Mandatory Verification After Every Code Change

Before finishing any task that modifies code (`src/`, `tests/`, `index.html`, config files), **always** run both type-checking and the full unit + integration test suite and ensure every check passes:

```bash
# Preferred when the dev container is already running (fast)
docker exec casesmith-app-1 sh -c "npx tsc --noEmit && npm test"

# Or standalone via Docker Compose (no local Node required)
docker compose run --rm test
docker compose run --rm test-integration
```

- `npm test` runs all Vitest unit tests and `tests/integration/` tests together.
- Do not consider a code change complete if `tsc --noEmit` or any unit/integration test fails.

## Codebase Conventions

- **Language**: Write code comments, JSDoc, and test descriptions in **English**.
- **Strict TypeScript**: Keep `strict: true` clean; avoid `any`.
- **Manifold WASM Memory**: Always free intermediate `Manifold` / `CrossSection` objects with `.delete()` / `safeDelete()` inside `try/finally` blocks.
- **Architecture**: Keep pure CAD geometry in `src/cad/` (DOM-free and testable in Node) and browser/UI code in `src/ui/` and `src/main.ts`.
