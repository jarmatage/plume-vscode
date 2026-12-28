// Run through `just e2e`, which sets E2E_DIR and starts the labels in parallel.
import { join } from "node:path";
import { defineConfig } from "@vscode/test-cli";

const versions = {
  // The oldest patch release that engines.vscode allows and has binaries for.
  minimum: "1.101.2",
  current: "1.151.1",
};
const PATH = "/usr/bin:/bin";
const run = process.env.E2E_DIR ?? "";

// One by one: `server` has to be the first to open a Tcl file, or it doesn't show
// that the extension starts by itself, and a glob gives them in any order.
const files = ["server", "editing", "colours", "restart"].map((name) => `out/e2e/${name}.test.js`);

/** All tests on the checkout, or `server` on the extension that scripts/install.mjs installed. */
function configuration(label, version, installed) {
  return {
    label,
    version,
    files: installed ? files.slice(0, 1) : files,
    // The checkout would hide the installed extension, which has the same name.
    extensionDevelopmentPath: installed ? "test/e2e/stub" : ".",
    workspaceFolder: "test/e2e/workspace",
    env: {
      // No user config of plume, which would change the findings.
      XDG_CONFIG_HOME: join(run, "config"),
      // Where VS Code writes the port that `colours` in util.ts asks for.
      E2E_USER_DATA: join(run, label),
      // No plume on PATH that could stand in for the installed one.
      ...(installed && { PATH, E2E_PATH: PATH }),
    },
    launchArgs: [
      `--user-data-dir=${join(run, label)}`,
      ...(installed
        ? // Without the flag, VS Code takes PATH from the login shell.
          [`--extensions-dir=${join(run, `${label}-ext`)}`, "--force-disable-user-env"]
        : ["--disable-extensions"]),
      "--remote-debugging-port=0",
      "--ozone-platform=headless",
    ],
    mocha: { ui: "bdd", timeout: 30_000 },
  };
}

export default defineConfig(
  Object.entries(versions).flatMap(([label, version]) => [
    configuration(label, version, false),
    configuration(`installed-${label}`, version, true),
  ]),
);
