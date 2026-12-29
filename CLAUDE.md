# plume-vscode

The VS Code extension for plume, the Tcl linter, formatter and language server in `../plume`. A thin client: it finds and starts `plume server`, and all logic about Tcl stays in plume.

## Layout

- `package.json` - also the extension's manifest: the language, the command and the settings
- `src/server.ts` - finds the program and reads its version; imports no `vscode`, so unit tests can run it
- `src/client.ts` - the one server of a window: start, stop and restart, in a queue
- `src/extension.ts` - `activate`: the output channel, the command, the change of `plume.path`
- `language-configuration.json` - comments, brackets, words and the indentation after Enter
- `syntaxes/tcl.tmLanguage.json` - the grammar, which colours Tcl before the server answers and what it leaves out
- `server.json` - the version and checksum of the plume that is bundled; `scripts/server.mjs` downloads it to `server/`, with the licences of what is linked into it; git ignores both
- `.vscodeignore` - names what goes into the `.vsix`; a new file that has to ship is added here and in `test/unit/manifest.test.ts`
- `scripts/install.mjs` - installs the `.vsix`, or the extension by its ID, into the VS Codes of `just e2e` and `just published`
- `test/grammar/` - Tcl samples, each with a snapshot of its scopes
- `test/unit/` - `node --test`, without VS Code
- `test/e2e/` - mocha inside a real VS Code, on the checkout and, from `stub/`, on the installed `.vsix`; the versions are in `.vscode-test.mjs`
- `esbuild.mjs` - bundles `src/` into `dist/`, with the licences of the npm packages in the bundle, and with `--tests` the tests into `out/`
- `.github/workflows/ci.yml` - runs the gate and `just e2e` on every pull request and every push to `main`
- `.github/workflows/release.yml` - on a `v*` tag, tests the `.vsix` and puts that file on a GitHub release and the Marketplace, by OIDC and without a stored token

## Commands

Use `just` (bare `just` lists the recipes).

- `just check` - format, lint, types, unit tests and the bundle. This is the gate; it needs no `plume` and no network.
- `just test --test-name-pattern=<regex>` - some of the unit tests
- `just test --test-update-snapshots` - rewrite the grammar's snapshots after a change to it; read their diff before committing
- `just e2e` - the tests in VS Code (80 s). Not in the gate, but in CI: run it after a change to `src/`, `test/e2e/`, the manifest or `server.json`.
- `just server` - download the pinned plume; `just e2e`, `just package` and `just hosts` do it themselves
- `just package` - make the `.vsix`
- `just hosts` - run the bundled plume in RHEL 8 and 9 compatible containers. Run it after a change to `server.json`.
- `just published` - the tests of the installed extension, with what the Marketplace has for the version in `package.json`. Run it after a release.
- `just fmt` - format
- `npm install --save-exact <package>` - change dependencies; never edit `package-lock.json` by hand

## Releasing

Set the version with `npm version --no-git-tag-version <version>`, give it a section in `CHANGELOG.md`, which becomes the notes of the release, and tag the commit on `main` with `v<version>`. A version number can't be used again on the Marketplace.
- If a job fails, run only that job again: a full rerun fails, because the GitHub release already exists.
- The Marketplace lists a new version only some minutes after the upload. Until then `just published` fails with "not found": wait, and don't publish again.
