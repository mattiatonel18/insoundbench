# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added

- Nonlinear solver: Newton-Raphson on the control voltages of nonlinear parts only, with the linear network factorized once (DK method). Plugin API: `ports` for nonlinear models.
- Diode component (`core/diode`) with silicon, germanium and LED presets and custom parameters, checked against an independent reference.
- `core/opamp` component: rail-to-rail op-amp with dominant pole (gain, GBW), output resistance and soft saturation between the supply pins.
- Components can read their state in the nonlinear part (`NonlinearContext`); component state is initialised from the DC operating point.

### Changed
- Newton iterations are damped (step halving) when a step makes the residual worse.

## [0.1.0] - 2026-12-01

Closes Phase 1 (linear solver).

### Added

- Dense LU linear solver with partial pivoting (`packages/core/src/solver/matrix.ts`).
- Circuit compiler and DC solver (modified nodal analysis) with resistor, voltage source and current source components.
- Transient analysis (`step()`) with trapezoidal integration, a capacitor and a sine source. RC filters match the formulas within 1 % up to fs/20.
- `docs/solver.md`: method, declared accuracy and measured performance.

### Changed

- Plugin API: separate `stampMatrix` / `stampRhs` phases and simulation time in the model context (still provisional). `docs/plugin-api.md` describes the new contract.

## [0.0.2] - 2026-11-30

Closes Phase 0 (repository, CI, deploy and format documentation).

### Added

- pnpm monorepo skeleton with the `core`, `audio` and `ui` packages, TypeScript, ESLint, Prettier and Vitest.
- `circuits/` folder for example circuits.
- `ui` package: Vite and Svelte 5 web app with an Italian/English language selector, and the app version and license shown in the footer.
- GitHub Actions CI (lint, typecheck, tests and build) on pull requests and on pushes to `main`.
- Automatic deployment of the static site to GitHub Pages from `main`.
- Circuit file format, version 1 (`docs/file-format.md`, types in `packages/core/src/format.ts`).
- Component plugin API, provisional until Phase 1 (`docs/plugin-api.md`, types in `packages/core/src/plugin.ts`).
- Labels, milestones (Phases 0-7) and one issue per phase on GitHub.

### Changed

- Branch protection on `main`: changes go through pull requests with the `check` job passing.

## [0.0.1] - 2026-11-30

### Added

- Initial repository files: license (GPL-3.0-or-later), README (English and Italian), contribution guide, code of conduct.
