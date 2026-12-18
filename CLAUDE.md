# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Build & Development Commands

```bash
make deps               # Install production npm dependencies (npm ci)
make deps-test          # Install all dependencies including dev/test + Playwright browsers
make dist               # Full build: clean deps install + webpack (use for first install or after package-lock changes)
make dist-wo-deps       # Webpack build only, skips deps install (use during active development)
make lint               # ESLint (errors only)
make lint-w-warn        # ESLint (errors + warnings)
make typecheck          # tsc on src and test (babel doesn't type-check); ignores errors in dependencies
make deploy             # rsync build output to /var/www/html/chaise/
make deploy-w-config    # deploy + rsync config files
make clean              # Remove build artifacts
make distclean          # Remove build artifacts + node_modules
```

Avoid bare `npm install` for setup since it can modify `package-lock.json` unintentionally; use `make npm-install-all-modules`. A deliberate single-dep bump (`npm install pkg@ver`, then verify the lock diff) is fine.

## Running Tests

All tests are Playwright E2E using Chromium. Tests require a deployed build (`make deploy`) and a running ERMrest backend.

```bash
make testparallel       # Run all 5 parallel test configurations (standard CI target)

# Run specific app test suites (sequential):
make testrecordset
make testrecord
make testrecordadd
make testrecordedit
make testnavbar
make testfooter
make testerrors
make testpermissions
make testmodel

# Run a single Playwright config file directly:
npx playwright test --project=chromium --config test/e2e/specs/all-features/recordset/presentation.config.ts
```

Parallel test configs are under `test/e2e/specs/{all-features,all-features-confirmation,default-config,delete-prohibited,model-app}/playwright.config.ts`.

## Using a Local ERMrestJS

By default, Chaise uses the ERMrestJS published to npm. To use a local clone:

```bash
# in ermrestjs directory:
npm link

# in chaise directory:
npm link @isrd-isi-edu/ermrestjs
```

## Code Conventions

- **Filenames**: kebab-case
- **Types/Classes/Enums**: PascalCase
- **Functions/variables**: camelCase; `_` prefix for private
- **Imports**: always use the `@isrd-isi-edu/chaise` alias (never relative paths):
  ```ts
  import { ConfigService } from '@isrd-isi-edu/chaise/src/services/config';
  ```
- **react-bootstrap**: import individual components, not the whole library:
  ```ts
  import Button from 'react-bootstrap/Button'; // ✅
  import { Button } from 'react-bootstrap';     // ❌
  ```
- Use `DisplayValue` instead of `dangerouslySetInnerHTML`
- Functional components only (class components only for special cases)
- Avoid `any` types
- Single quotes, semicolons, 2-space indent
- All functions must have proper JSDoc comments (you can skip the return type if it's self-explanatory)
- **SCSS colors**: never use a hex/literal color directly in SCSS. Either reuse an existing general-purpose entry from `src/assets/scss/maps/_color-map.scss`, or add a new entry there and reference it via `map.get(variables.$color-map, '<key>')`.
- **SCSS imports**: use `@use`, never `@import`. The only exception is `_chaise-alert.scss`, which has to `@import` Bootstrap's Sass source. Its deprecation warnings are silenced for every file in `webpack/app.config.js`, so a new `@import` elsewhere wouldn't warn.

## Commit Messages

Uses semantic-release with conventional commits:

```
<type>(<scope>): <subject>
```

Types that trigger releases: `feat` (minor), `fix` / `perf` / `refactor` (patch).
Types that don't: `docs`, `chore`, `test`, `ci`.

Common scopes: `record`, `recordset`, `recordedit`, `viewer`, `facet`, `export`, `hatrac`, `deps`, `deps-dev`, `build`, `types`.

## Apps

App-specific implementation references live under `docs/dev-docs/` and are auto-loaded into Claude's context (via path-scoped rules in `.claude/rules/`) when working on the relevant app:

- **Record**: [`docs/dev-docs/record-app.md`](docs/dev-docs/record-app.md) — provider state, flow control, condition gating
- **Viewer**: [`docs/dev-docs/viewer-app.md`](docs/dev-docs/viewer-app.md) — file layout, init sequence, postMessage protocol
