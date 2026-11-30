# Contributing to Insoundbench

Thanks for your interest! Insoundbench is licensed under **GPL-3.0-or-later**: by contributing you agree that your contribution is released under the same license.

## Ground rules

- Code, comments, identifiers and commit messages are written in **English**.
- User interface text is never hard-coded: it goes through the translation files (Italian and English).
- Do not use trademarked pedal names or copy graphics from commercial products.
- If you add or reuse third-party code or libraries, state their license in the pull request. They must be compatible with GPL-3.0-or-later.
- Keep changes small and focused. Work belongs to the current roadmap phase; open an issue first for anything outside it.

## Workflow

1. Fork the repository or create a branch from `main` (`feat/short-description`, `fix/short-description`, `docs/...`).
2. Make your change, with tests where it makes sense.
3. Run `pnpm lint`, `pnpm test` and `pnpm build` locally (available from Phase 0 onwards).
4. Open a pull request against `main`. CI must pass before merging.

## Commit messages

We follow [Conventional Commits](https://www.conventionalcommits.org/):

```
feat(core): add diode exponential model
fix(ui): keep wire attached when moving a component
docs: describe the subcircuit JSON format
```

Common types: `feat`, `fix`, `docs`, `test`, `refactor`, `perf`, `build`, `ci`, `chore`.
Common scopes: `core`, `audio`, `ui`, `docs`.

## Issues and labels

Labels: `core`, `audio`, `ui`, `docs`, `good first issue`. Each roadmap phase has a milestone.

## Versioning

Semantic Versioning, one version for the whole monorepo. Notable changes go in `CHANGELOG.md`.
