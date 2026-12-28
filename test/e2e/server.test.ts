import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import * as vscode from "vscode";
import { api, eventually, findings, openBad } from "./util";

describe("the server", () => {
  it("reports its findings", async () => {
    const document = await openBad();
    const found = await eventually("the finding", () => findings(document.uri));
    assert.deepEqual(
      found.map(({ code, message, range, severity }) => ({ code, message, range, severity })),
      [
        {
          code: "unknown-variable",
          message: `can't read "nme": no such variable`,
          range: new vscode.Range(1, 9, 1, 13),
          severity: vscode.DiagnosticSeverity.Error,
        },
      ],
    );
  });

  it("formats the document", async () => {
    const document = await openBad();
    await eventually("the finding", () => findings(document.uri));
    const formatted = 'proc greet {name} {\n    puts "hi $nme"\n}\ngreet World\n';
    try {
      // Shortly after VS Code 1.151 has started, the command can do nothing.
      await eventually("the formatted text", async () => {
        await vscode.commands.executeCommand("workbench.action.focusActiveEditorGroup");
        await vscode.commands.executeCommand("editor.action.formatDocument");
        return document.getText() === formatted;
      });
      assert.equal(document.getText(), formatted);
    } finally {
      await vscode.commands.executeCommand("workbench.action.files.revert");
    }
  });

  it("shows a hover", async () => {
    const document = await openBad();
    await eventually("the finding", () => findings(document.uri));
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      "vscode.executeHoverProvider",
      document.uri,
      new vscode.Position(3, 1),
    );
    const text = hovers
      .flatMap((hover) => hover.contents)
      .map((content) => (typeof content === "string" ? content : content.value))
      .join("\n");
    assert.match(text, /greet.*name/);
  });

  it("needs no plume on PATH", function () {
    const given = process.env.E2E_PATH;
    if (given === undefined) {
      this.skip(); // Only the runs on the installed extension take care of PATH.
    }
    assert.equal(process.env.PATH, given);
    for (const directory of given.split(":")) {
      assert.ok(!existsSync(join(directory, "plume")), `there is a plume in ${directory}`);
    }
  });

  it("is named with its version in the output channel", async () => {
    const { client, logUri } = await api();
    const { command, version } = await eventually("a server", () => client.running);
    const extension = vscode.extensions.getExtension("jarmatage.plume-tcl");
    assert.equal(command, join(extension?.extensionPath ?? "", "server", "plume"));
    const line = `using ${command}, version ${version}`;
    await eventually("the log line", () =>
      readFileSync(join(logUri.fsPath, "plume.log"), "utf8").includes(line),
    );
  });
});
