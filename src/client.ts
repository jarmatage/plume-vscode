import { homedir } from "node:os";
import * as vscode from "vscode";
import {
  CloseAction,
  type ErrorHandler,
  LanguageClient,
  type LanguageClientOptions,
  State,
} from "vscode-languageclient/node";
import { findServer, readVersion, ServerError } from "./server";

/** How long a server may take to answer `initialize`, in milliseconds. */
const START_LIMIT = 10_000;

interface Current {
  client: Client;
  command: string;
  version: string;
}

/**
 * A language client that leaves its first start and its end to `PlumeClient`:
 * the library would show several messages for a server that doesn't come up, and
 * would restart one that is being replaced. In between, the library's own
 * handling of crashes applies.
 */
class Client extends LanguageClient {
  supervised = false;

  constructor(command: string, cwd: string, options: LanguageClientOptions) {
    const errorHandler: ErrorHandler = {
      error: (error, message, count) => fallback.error(error, message, count),
      closed: () =>
        this.supervised ? fallback.closed() : { action: CloseAction.DoNotRestart, handled: true },
    };
    super(
      "plume",
      "plume",
      { command, args: ["server"], options: { cwd } },
      { ...options, errorHandler, initializationFailedHandler: () => false },
    );
    const fallback = this.createDefaultErrorHandler();
  }

  override error(message: string, data?: unknown, show?: boolean | "force"): void {
    super.error(message, data, this.supervised ? show : false);
  }
}

/** The one `plume server` of this window, and the language client that talks to it. */
export class PlumeClient {
  readonly #log: vscode.LogOutputChannel;
  /** The path of the program that comes with the extension. */
  readonly #bundled: string;
  #current: Current | undefined;
  /** The last start, stop or restart. They run one at a time, or two would leave two servers. */
  #queue: Promise<void> = Promise.resolve();

  constructor(log: vscode.LogOutputChannel, bundled: string) {
    this.#log = log;
    this.#bundled = bundled;
  }

  /** The server that answers now, if any. */
  get running(): { command: string; version: string; pid: number } | undefined {
    const current = this.#current;
    const pid = current?.client.serverProcess?.pid;
    if (current?.client.state !== State.Running || pid === undefined) {
      return undefined;
    }
    return { command: current.command, version: current.version, pid };
  }

  /** Starts the server. A failure is shown to the user; the promise doesn't reject. */
  start(): Promise<void> {
    return this.restart();
  }

  /** Replaces the server, if there is one, by a new one, found anew. */
  restart(): Promise<void> {
    return this.#enqueue(async () => {
      await this.#stop();
      await this.#start();
    });
  }

  stop(): Promise<void> {
    return this.#enqueue(() => this.#stop());
  }

  #enqueue(task: () => Promise<void>): Promise<void> {
    this.#queue = this.#queue.then(task).catch((error) => this.#fail(error));
    return this.#queue;
  }

  async #start(): Promise<void> {
    const home = homedir();
    const setting: unknown = vscode.workspace.getConfiguration("plume").get("path") ?? "";
    if (typeof setting !== "string") {
      throw new ServerError("The setting plume.path has to be a string.");
    }
    const server = findServer(setting, { bundled: this.#bundled, home });
    const { command, source } = server;
    const version = await readVersion(server, home);
    this.#log.info(`using ${command}, version ${version}`);

    // Not in the workspace folder, the library's default: plume looks up tclsh
    // on PATH, where an entry `.` would find a program of the opened folder.
    const client = new Client(command, home, {
      documentSelector: [
        { language: "tcl", scheme: "file" },
        { language: "tcl", scheme: "untitled" },
      ],
      outputChannel: this.#log,
    });
    try {
      await started(client);
    } catch (error) {
      throw new ServerError(`"${command} server" didn't start (${source}): ${messageOf(error)}`);
    }
    client.supervised = true;
    this.#current = { client, command, version };
  }

  async #stop(): Promise<void> {
    const client = this.#current?.client;
    this.#current = undefined;
    if (client === undefined) {
      return;
    }
    client.supervised = false;
    try {
      if (client.state === State.Starting) {
        // It is recovering from a crash, and can't be stopped until it is up.
        await started(client);
      }
      // Unlike `stop`, this also keeps the client from ever starting again.
      await client.dispose();
    } catch (error) {
      // The server hangs, and the library kills it, or it is gone.
      this.#log.warn(`the server didn't stop by itself: ${messageOf(error)}`);
    }
  }

  #fail(error: unknown): void {
    const message = messageOf(error);
    this.#log.error(message);
    const openSettings = "Open Settings";
    // Not awaited: the message stays until the user closes it.
    void vscode.window.showErrorMessage(message, openSettings).then((choice) => {
      if (choice === openSettings) {
        void vscode.commands.executeCommand("workbench.action.openSettings", "plume.path");
      }
    });
  }
}

/** Waits until the server of `client` is up. One that takes too long is killed. */
async function started(client: LanguageClient): Promise<void> {
  let timer: NodeJS.Timeout | undefined;
  const limit = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      client.serverProcess?.kill("SIGKILL");
      reject(new Error(`no answer within ${START_LIMIT / 1000} s`));
    }, START_LIMIT);
  });
  try {
    await Promise.race([client.start(), limit]);
  } finally {
    clearTimeout(timer);
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
