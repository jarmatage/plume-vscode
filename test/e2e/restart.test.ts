import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import type { Api } from "../../src/extension";
import { api, eventually, findings, openBad, processes, sleep } from "./util";

const MISSING = "/nowhere/plume";

function setPath(value: unknown): Thenable<void> {
  return vscode.workspace
    .getConfiguration("plume")
    .update("path", value, vscode.ConfigurationTarget.Global);
}

describe("restarting", () => {
  let plume: Api["client"];
  let uri: vscode.Uri;
  let shown: string[];
  const showErrorMessage = vscode.window.showErrorMessage;

  /** Waits until a server other than `old` is the only one and has given its findings. */
  async function replaced(old: number): Promise<number> {
    const { pid } = await eventually("a new server", () => {
      const running = plume.running;
      return running?.pid !== old && running;
    });
    await eventually("the findings", () => findings(uri));
    await eventually("only the new server", () => {
      const pids = processes();
      return pids.length === 1 && pids[0] === pid;
    });
    return pid;
  }

  beforeEach(async () => {
    plume = (await api()).client;
    uri = (await openBad()).uri;
    await eventually("a server", () => plume.running);
    await eventually("the findings", () => findings(uri));
    shown = [];
    vscode.window.showErrorMessage = (async (message: string) => {
      shown.push(message);
      return undefined;
    }) as typeof showErrorMessage;
  });

  afterEach(async () => {
    vscode.window.showErrorMessage = showErrorMessage;
    await setPath(undefined);
  });

  function pid(): number {
    const running = plume.running;
    assert.ok(running);
    return running.pid;
  }

  it("gives a new server and the findings again", async () => {
    const old = pid();
    await vscode.commands.executeCommand("plume.restart");
    await replaced(old);
    assert.deepEqual(shown, []);
  });

  it("leaves one server when asked twice at once", async () => {
    const old = pid();
    await Promise.all([
      vscode.commands.executeCommand("plume.restart"),
      vscode.commands.executeCommand("plume.restart"),
    ]);
    await replaced(old);
    assert.deepEqual(shown, []);
  });

  it("leaves one server when it crashes at the same time", async () => {
    const old = pid();
    process.kill(old, "SIGKILL");
    // Meanwhile the library notices the crash and starts one of its own.
    for (let i = 0; i < 5; i++) {
      await sleep(5);
      await vscode.commands.executeCommand("plume.restart");
      process.kill(pid(), "SIGKILL");
    }
    await vscode.commands.executeCommand("plume.restart");
    await replaced(old);
    await sleep(2500); // The library kills what is left of a server after 2 s.
    // The crashes themselves may be reported, but nothing of a replaced client.
    assert.deepEqual(
      shown.filter((message) => message.includes("disposed")),
      [],
    );
  });

  it("isn't needed after a crash", async () => {
    const old = pid();
    process.kill(old, "SIGKILL");
    await replaced(old);
  });

  it("replaces a server that hangs", async () => {
    const old = pid();
    process.kill(old, "SIGSTOP");
    await vscode.commands.executeCommand("plume.restart");
    await replaced(old);
    await sleep(500);
    assert.deepEqual(shown, []);
  });

  it("happens when plume.path changes, and a wrong one starts nothing", async () => {
    const command = plume.running?.command;
    assert.ok(command);
    await setPath(MISSING);
    await eventually("the message", () => shown.length > 0);
    await eventually("no server", () => processes().length === 0);
    assert.equal(findings(uri), undefined);
    // Time for a second message or a server that shouldn't come.
    await sleep(1000);
    assert.equal(shown.length, 1);
    assert.ok(shown[0]?.includes(MISSING) && shown[0].includes("plume.path"), shown[0]);
    assert.equal(plume.running, undefined);
    assert.deepEqual(processes(), []);

    await setPath(command);
    await replaced(0);
    assert.equal(shown.length, 1);
  });

  for (const [what, name, script, reason] of [
    ["ends at once", "ends", "exit 3", ""],
    ["never answers", "hangs", "exec sleep 60", "10 s"],
  ] as const) {
    it(`gives one message for a server that ${what}`, async () => {
      const directory = join(process.env.E2E_DIR ?? "", `${name}-${process.pid}`);
      mkdirSync(directory);
      const fake = join(directory, "plume");
      const version = '[ "$1" = --version ] && echo plume 9.9.9 && exit';
      writeFileSync(fake, `#!/bin/sh\n${version}\n${script}\n`, { mode: 0o755 });
      await setPath(fake);
      await eventually("the message", () => shown.length > 0);
      await sleep(1000);
      assert.equal(shown.length, 1, shown.join("\n"));
      for (const part of [fake, "plume.path", reason]) {
        assert.ok(shown[0]?.includes(part), shown[0]);
      }
      assert.deepEqual([...processes(), ...processes("sleep")], []);

      await setPath(undefined);
      await replaced(0);
      await sleep(2500);
      assert.equal(shown.length, 1, shown.join("\n"));
    });
  }

  it("explains a plume.path that isn't a string", async () => {
    await setPath(5);
    await eventually("the message", () => shown.length > 0);
    assert.deepEqual(shown, ["The setting plume.path has to be a string."]);
  });
});
