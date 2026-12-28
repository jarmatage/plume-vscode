# Developer commands. `just check` is the gate: work is done when it passes.

default:
    @just --list

# Install dependencies and the git hooks
setup:
    npm ci
    -git rev-parse --git-dir > /dev/null 2>&1 && prek install

# Report missing tools
doctor:
    @command -v node > /dev/null || echo "MISSING node 22.14 or later: https://nodejs.org"
    @command -v npm > /dev/null || echo "MISSING npm: it comes with node"
    @command -v prek > /dev/null || echo "MISSING prek (git hooks): uv tool install prek, or cargo install --locked prek"
    @command -v curl > /dev/null || echo "MISSING curl (just server): https://curl.se"
    @command -v docker > /dev/null || echo "MISSING docker (just hosts): https://docs.docker.com/engine/install"
    @/sbin/ldconfig -p | grep -q libnss3.so || echo "MISSING libnss3 (just e2e): sudo apt install libnss3"
    @test -d node_modules || echo "MISSING dependencies: just setup"

# Format
fmt:
    npx biome format --write

# Fail if anything is unformatted
fmt-check:
    npx biome format

# Lint; warnings are errors
lint:
    npx biome lint --error-on-warnings

# Check the types
typecheck:
    npx tsc

# `just test --test-update-snapshots` rewrites test/grammar/*.snap: read the diff.
# Run the unit tests; extra arguments go to `node --test` (just test --test-name-pattern=version)
[positional-arguments]
test *args:
    node esbuild.mjs --tests
    node --enable-source-maps --test "$@" 'out/unit/**/*.test.js'

# Test in the oldest supported VS Code and a current one: the checkout, and the installed .vsix
e2e: package
    @just _vscode "plume-tcl-linux-x64-$(node -p 'require("./package.json").version').vsix" "minimum current installed-minimum installed-current"

# Test the extension that the Marketplace has for this version, installed without a login
published:
    @just _vscode "$(node -p 'const { publisher, name, version } = require("./package.json"); `${publisher}.${name}@${version}`')" "installed-minimum installed-current"

# Install `extension`, a .vsix or an ID, and run the tests of `labels` side by side
_vscode extension labels:
    #!/bin/sh
    set -eu
    node esbuild.mjs --tests
    # A short path: VS Code puts a socket below it.
    E2E_DIR=$(mktemp -d)
    export E2E_DIR
    trap 'rm -rf "$E2E_DIR"' EXIT
    mkdir "$E2E_DIR/config"
    # First, as it downloads each VS Code that is missing.
    node scripts/install.mjs "{{extension}}"
    labels="{{labels}}"
    for label in $labels; do
        (
            code=0
            npx vscode-test --label "$label" > "$E2E_DIR/$label.log" 2>&1 || code=$?
            echo $code > "$E2E_DIR/$label.code"
        ) &
    done
    wait
    failed=0
    for label in $labels; do
        echo "== $label"
        # Without what VS Code itself logs around the report.
        grep -E '^ |tests? failed|^Exit code' "$E2E_DIR/$label.log" | grep -vE "^ +('|code:|message:)" || cat "$E2E_DIR/$label.log"
        [ "$(cat "$E2E_DIR/$label.code")" = 0 ] || failed=1
    done
    exit $failed

# Download the plume that server.json pins into server/plume, checked
server:
    node scripts/server.mjs

# Bundle the extension into dist/
build:
    node esbuild.mjs

# Make plume-tcl-linux-x64-<version>.vsix, with the server inside
package: _no-package server build
    npx vsce package --target linux-x64 --no-dependencies

# Remove an earlier .vsix, so that a failure leaves none to pass on
_no-package:
    rm -f "plume-tcl-linux-x64-$(node -p 'require("./package.json").version').vsix"

# Run the bundled server in containers that are like RHEL 8 and 9
hosts: server
    #!/bin/sh
    set -u
    version=$(node -p 'require("./server.json").version') || exit 1
    # Runs the server in $1 with the other arguments.
    plume() {
        image=$1
        shift
        docker run --rm -i -v "$PWD/server/plume:/plume:ro" "$image" /plume "$@" 2>&1
    }
    try() {
        # By itself, or the progress of the download gets into what is compared.
        docker image inspect "$1" > /dev/null 2>&1 || docker pull -q "$1" > /dev/null || return 1
        found=$(plume "$1" --version < /dev/null)
        if [ "$found" != "plume $version" ]; then
            echo "$1: expected plume $version, found: $found" >&2
            return 1
        fi
        found=$(echo 'proc f {} { puts $b }' | plume "$1" check -)
        code=$?
        case "$code $found" in
            "1 "*unknown-variable*) echo "$1: plume $version starts and reports a finding" ;;
            *) echo "$1: expected unknown-variable and exit code 1, found $code: $found" >&2; return 1 ;;
        esac
    }
    try almalinux:8 &
    eight=$!
    try almalinux:9 &
    nine=$!
    failed=0
    wait $eight || failed=1
    wait $nine || failed=1
    exit $failed

# The gate: everything that must pass before work is done
check: fmt-check lint typecheck test build
