// Finding the plume program. Nothing here imports `vscode`, so that the unit
// tests run without it.
import { execFile } from "node:child_process";
import { accessSync, constants, statSync } from "node:fs";
import { isAbsolute, join } from "node:path";

/** Why no server can be started, worded for the user. */
export class ServerError extends Error {
  override name = "ServerError";
}

/** How long `plume --version` may take, in milliseconds. */
const VERSION_LIMIT = 5000;

/** A program to run as the server, and where its path comes from, worded for the user. */
export interface Server {
  command: string;
  source: "plume.path" | "the bundled server";
}

const ADVICE = "Install the extension again, or set plume.path to another plume";

/** The server to run: the one `plume.path` names, or the bundled one if the setting is empty. */
export function findServer(setting: string, env: { bundled: string; home: string }): Server {
  const path = setting.trim();
  if (path === "") {
    const problem = whyNotRunnable(env.bundled);
    if (problem !== undefined) {
      throw new ServerError(`The bundled server is ${env.bundled}, and ${problem}. ${ADVICE}.`);
    }
    return { command: env.bundled, source: "the bundled server" };
  }
  const absolute = path.startsWith("~/") ? join(env.home, path.slice(2)) : path;
  if (!isAbsolute(absolute)) {
    throw new ServerError(
      `The setting plume.path is "${path}", and it has to be an absolute path or start with "~/".`,
    );
  }
  const problem = whyNotRunnable(absolute);
  if (problem !== undefined) {
    throw new ServerError(`The setting plume.path is "${path}", and ${problem}.`);
  }
  return { command: absolute, source: "plume.path" };
}

/** Runs `<command> --version` in `cwd` and returns the version of plume. */
export function readVersion({ command, source }: Server, cwd: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const fail = (problem: string) => {
      const advice = source === "the bundled server" ? ` ${ADVICE}.` : "";
      reject(new ServerError(problem.replace(/\.?$/, ".") + advice));
    };
    const options = { cwd, timeout: VERSION_LIMIT, killSignal: "SIGKILL" } as const;
    const child = execFile(command, ["--version"], options, (error, stdout, stderr) => {
      const version = /^plume (\S+)\s*$/.exec(stdout)?.[1];
      if (error === null && version !== undefined) {
        resolve(version);
      } else if (error?.killed) {
        const seconds = VERSION_LIMIT / 1000;
        fail(`"${command} --version" gave no answer within ${seconds} s (${source})`);
      } else if (error !== null) {
        const reason = stderr.trim() || error.message;
        fail(`"${command} --version" failed (${source}): ${reason}`);
      } else {
        fail(`"${command}" is not plume (${source})`);
      }
    });
    // A program that reads its input gets none, and one that is gone doesn't
    // matter here: the callback reports it.
    child.stdin?.on("error", () => {});
    child.stdin?.end();
  });
}

function whyNotRunnable(path: string): string | undefined {
  try {
    if (!statSync(path).isFile()) {
      return "that is not a file";
    }
  } catch (error) {
    const missing = ["ENOENT", "ENOTDIR"].includes((error as NodeJS.ErrnoException).code ?? "");
    return missing ? "there is no such file" : `it can't be read: ${(error as Error).message}`;
  }
  try {
    accessSync(path, constants.X_OK);
  } catch {
    return "that file is not executable";
  }
  return undefined;
}
