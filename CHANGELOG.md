# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- pnpm monorepo skeleton with the `core`, `audio` and `ui` packages, TypeScript, ESLint, Prettier and Vitest.
- `circuits/` folder for example circuits.
- `ui` package: Vite + Svelte web app with an empty page, an Italian/English language selector and the version in the footer.

## [0.0.1] - 2026-11-30

### Added
- Initial repository files: license (GPL-3.0-or-later), README (English and Italian), contribution guide, code of conduct.
- GitHub Actions workflow that runs lint, typecheck, tests and build on every pull request and push to `main`.
- Circuit file format (version 1) and component plugin API: documentation in `docs/` and TypeScript types in `core`.

## [0.0.2] - 2026-11-30

### Added