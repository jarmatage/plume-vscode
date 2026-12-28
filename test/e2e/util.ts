import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import type { Api } from "../../src/extension";

/** Calls `probe` until it gives a value, and fails after `limit` ms. */
export async function eventually<T>(
  what: string,
  probe: () => T | undefined | false | Promise<T | undefined | false>,
  limit = 15_000,
): Promise<T> {
  const end = Date.now() + limit;
  for (;;) {
    const value = await probe();
    if (value !== undefined && value !== false) {
      return value;
    }
    assert.ok(Date.now() < end, `timed out waiting for: ${what}`);
    await sleep(50);
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function api(): Promise<Api> {
  const extension = vscode.extensions.getExtension<Api>("jarmatage.plume-tcl");
  assert.ok(extension, "the extension is not installed");
  return extension.activate();
}

/** Opens `bad.tcl` of the test workspace as it is on disk. */
export function openBad(): Promise<vscode.TextDocument> {
  return openSample("bad.tcl");
}

/** Opens the file `name` of the test workspace as it is on disk. */
export async function openSample(name: string): Promise<vscode.TextDocument> {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder);
  const uri = vscode.Uri.joinPath(folder.uri, name);
  const document = await vscode.workspace.openTextDocument(uri);
  await vscode.window.showTextDocument(document);
  return document;
}

/** plume's findings of `uri`, or undefined if there are none. */
export function findings(uri: vscode.Uri): vscode.Diagnostic[] | undefined {
  const all = vscode.languages.getDiagnostics(uri).filter((d) => d.source === "plume");
  return all.length > 0 ? all : undefined;
}

/** The process ids of the programs called `program` that this extension host started. */
export function processes(program = "plume"): number[] {
  return readdirSync("/proc")
    .filter((name) => /^\d+$/.test(name))
    .filter((pid) => {
      try {
        const stat = readFileSync(`/proc/${pid}/stat`, "utf8");
        const [, name, state, parent] = /^\d+ \((.*)\) (\S) (\d+)/s.exec(stat) ?? [];
        return name === program && state !== "Z" && Number(parent) === process.pid;
      } catch {
        return false; // It ended meanwhile.
      }
    })
    .map(Number);
}

/**
 * The pieces of the visible lines of the editor and their colours, read from
 * the page of VS Code over its debugging port: no API gives them.
 */
export async function colours(): Promise<{ text: string; colour: string }[]> {
  const portFile = join(process.env.E2E_USER_DATA ?? "", "DevToolsActivePort");
  const [port] = readFileSync(portFile, "utf8").split("\n");
  const response = await fetch(`http://127.0.0.1:${port}/json`);
  const targets = (await response.json()) as { type: string; webSocketDebuggerUrl: string }[];
  const page = targets.find((target) => target.type === "page");
  assert.ok(page, "VS Code has no page to debug");
  const expression = `JSON.stringify(
    [...document.querySelectorAll(".view-lines span span")].map((span) => ({
      text: span.textContent,
      colour: getComputedStyle(span).color,
    })),
  )`;
  const socket = new WebSocket(page.webSocketDebuggerUrl);
  try {
    const answer = await new Promise<string>((resolve, reject) => {
      socket.onopen = () =>
        socket.send(JSON.stringify({ id: 1, method: "Runtime.evaluate", params: { expression } }));
      socket.onmessage = (event) => resolve(String(event.data));
      socket.onerror = () => reject(new Error("the debugging port of VS Code gave an error"));
      socket.onclose = () => reject(new Error("the debugging port of VS Code closed"));
    });
    return JSON.parse(JSON.parse(answer).result.result.value);
  } finally {
    socket.close();
  }
}
