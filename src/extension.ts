import * as vscode from "vscode";
import { PlumeClient } from "./client";

/** What `activate` returns, for the tests. */
export interface Api {
  client: PlumeClient;
  logUri: vscode.Uri;
}

let client: PlumeClient | undefined;

export function activate(context: vscode.ExtensionContext): Api {
  const log = vscode.window.createOutputChannel("plume", { log: true });
  const plume = new PlumeClient(log, context.asAbsolutePath("server/plume"));
  client = plume;
  context.subscriptions.push(
    log,
    vscode.commands.registerCommand("plume.restart", () => plume.restart()),
    vscode.workspace.onDidChangeConfiguration((event) => {
      if (event.affectsConfiguration("plume.path")) {
        void plume.restart();
      }
    }),
  );
  void plume.start();
  return { client: plume, logUri: context.logUri };
}

export function deactivate(): Promise<void> | undefined {
  return client?.stop();
}
