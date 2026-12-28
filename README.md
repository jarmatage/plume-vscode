# plume for VS Code

Findings, formatting and navigation for Tcl 8.6 while you type, from [plume](https://github.com/jarmatage/plume)'s language server. It works on `.tcl`, `.tm`, `.sdc` and `.upf` files, on x86_64 Linux: a local desktop, WSL or Remote-SSH.

It shows what `plume check` reports, formats like `plume format`, and offers quick fixes, hover, go to definition, references, rename, completion, signature help and symbols. Rules and formatting are configured in `plume.toml`, not in VS Code, so the editor and the command line agree.

## Installing

The extension runs where your files are, on x86_64 Linux: RHEL 8 or 9, or anything newer. A plain window of VS Code on Windows or macOS can't install it, but one that is connected to such a Linux by WSL or Remote-SSH can.

1. Open the window in which you edit Tcl. With WSL or Remote-SSH, that is the connected window.
2. In the Extensions view, search for `jarmatage.plume-tcl` and install **plume for Tcl**. It is [on the Marketplace](https://marketplace.visualstudio.com/items?itemName=jarmatage.plume-tcl).
3. Open a Tcl file. If the window asks for it, reload it.

Where the Marketplace can't be reached, install from a file:

1. Download `plume-tcl-linux-x64-<version>.vsix` from the [latest release](https://github.com/jarmatage/plume-vscode/releases/latest). With WSL or Remote-SSH, copy it to that side.
2. In the same window, run **Extensions: Install from VSIX...** in the command palette and choose the file.

## Setting up

The extension needs VS Code 1.101 or later and nothing else: the server comes with it. To run another `plume`, set `plume.path`. The output channel "plume" says which program runs, and its version.

| Setting | |
|---|---|
| `plume.path` | The program to run: an absolute path, or one that starts with `~/`. Empty means the one that comes with the extension. A workspace can set it, which counts only once you trust the workspace. |
| `plume.trace.server` | How much of each message to and from the server is traced: `messages`, `compact` or `verbose`. |

To fix what can be fixed safely on every save:

```json
"[tcl]": {
  "editor.codeActionsOnSave": { "source.fixAll.plume": "explicit" }
}
```

## Colours

A grammar colours comments, strings, variables, numbers and keywords at once. When the server has read the file, it adds what only it can tell, such as a call of a proc from another file. The extension turns these colours on for Tcl in every theme, also in one that doesn't ask for them. To leave that to the theme again:

```json
"[tcl]": {
  "editor.semanticHighlighting.enabled": "configuredByTheme"
}
```

`false` turns the server's colours off. It has to be under `[tcl]`: the extension's default for Tcl wins over a value for all languages.

## When something is wrong

- **plume: Restart Server**, in the command palette, starts a new server. A change of `plume.path` does so by itself, and a change of `plume.toml` needs no restart.
- The output channel "plume" has the errors of the server.
- To trace the messages, run **Developer: Set Log Level...**, choose "plume" and then "Trace".

## Developing

You need Node 22.14 or later, [just](https://just.systems) and [prek](https://prek.j178.dev).

```sh
just setup    # dependencies and git hooks
just check    # the gate: format, lint, types, unit tests, bundle
just e2e      # tests in two versions of VS Code, with the bundled plume
just package  # plume-tcl-linux-x64-<version>.vsix
just hosts    # the bundled plume in containers like RHEL 8 and 9; needs docker
```

`just e2e` and F5, which opens a window with the extension, run the plume that `server.json` pins. `just server` downloads it. To try a plume of your own, set `plume.path`.

`just e2e` downloads VS Code the first time. It needs `libnss3` (`just doctor` tells), but no display.

After a change to the grammar in `syntaxes/`, `just test --test-update-snapshots` rewrites the snapshots in `test/grammar/`; read their diff before you commit it.

To bundle another version of plume, change both values in `server.json`: `version`, and `sha256`, which is in the release's `plume-x86_64-unknown-linux-musl.tar.gz.sha256`:

```sh
curl -fsSL https://github.com/jarmatage/plume/releases/download/v<version>/plume-x86_64-unknown-linux-musl.tar.gz.sha256
```

Then run `just hosts` and `just e2e`.

## License

MIT; see [LICENSE](LICENSE). The `.vsix` also holds the licences of the third-party code in it: `server/THIRD-PARTY-LICENSES.txt` for plume, and `dist/THIRD-PARTY-LICENSES.txt` for the npm packages.
