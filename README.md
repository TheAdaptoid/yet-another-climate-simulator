# TypeScript React template

Start a React app with Vite, TypeScript, and npm. Use the latest Node 24 release
(at least 24.15). If you use nvm, run `nvm install` and `nvm use` in the
project.

## Start a project

1. Copy the template files to the root of a new repository. Include `.github/`
   and the other dotfiles.
2. Set the project name in `package.json` and the page title in `index.html`.
3. Run `npm install --package-lock-only` to update the name in the lockfile.
   Commit the updated lockfile.
4. Run `npm ci`, then `npm run dev`. Open the URL Vite prints.
5. Replace the counter in `src/App.tsx` and its tests with your first feature.

## Run checks

CI runs these commands from the root of your new project:

```sh
npm ci
npm run format:check
npm run lint
npm run typecheck
npm test
npm run build
```

Run `npm run format` to apply Prettier. ESLint fails on warnings, rejects
skipped tests, and forbids `useEffect`. Derive values during render and handle
user actions in event handlers. Vitest rejects focused tests and requires 100%
statement, branch, function, and line coverage for each source file.

Vite writes the production build to `dist/`. Run `npm run preview` to serve that
build locally.

## Code conventions

- Use named exports for app modules. Declare named functions with `function` and
  use arrows for callbacks. Give exported functions explicit return types.
- Use `type` for type declarations and `T[]` or `readonly T[]` for arrays. Keep
  type-only imports and exports in separate declarations.
- Use camelCase for variables and PascalCase for type names. Sort imports and
  grouped exports with `npm run lint -- --fix`.
- Narrow unknown values before using them. Use `as const` for literal types when
  needed. ESLint rejects other assertions and TypeScript bypass comments.
- Use braces for control flow, even for a single statement.
