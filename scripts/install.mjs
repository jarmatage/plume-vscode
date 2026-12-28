// `node scripts/install.mjs <extension>`, run by `just e2e` with a .vsix and by
// `just published` with an ID, which is `publisher.name@version`: installs it into
// each VS Code that .vscode-test.mjs tests an installed extension in.
import { execFile } from "node:child_process";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  downloadAndUnzipVSCode,
  resolveCliPathFromVSCodeExecutablePath,
  SilentReporter,
} from "@vscode/test-electron";
import configurations from "../.vscode-test.mjs";

const LIMIT = 60_000;

const [extension] = process.argv.slice(2);
const directory = process.env.E2E_DIR;
if (extension === undefined || directory === undefined) {
  throw new Error("usage: E2E_DIR=<directory> node scripts/install.mjs <.vsix or ID>");
}

const env = {
  ...process.env,
  // VS Code's CLI would wait for an answer to a question in WSL.
  DONT_PROMPT_WSL_INSTALL: "1",
};
// In VS Code's own terminal, the CLI would install into the VS Code in use.
delete env.VSCODE_IPC_HOOK_CLI;

const installed = configurations.filter(({ label }) => label.startsWith("installed-"));
await Promise.all(
  installed.map(async ({ label, version }) => {
    const reporter = new SilentReporter();
    const code = await downloadAndUnzipVSCode({ version, reporter });
    const args = [
      `--user-data-dir=${join(directory, label)}`,
      `--extensions-dir=${join(directory, `${label}-ext`)}`,
      "--install-extension",
      extension,
    ];
    const options = { env, timeout: LIMIT, killSignal: "SIGKILL" };
    const cli = resolveCliPathFromVSCodeExecutablePath(code);
    const child = promisify(execFile)(cli, args, options);
    child.child.stdin.end();
    await child;
    console.log(`installed ${extension} in VS Code ${version}`);
  }),
);
