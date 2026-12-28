import assert from "node:assert/strict";
import * as vscode from "vscode";
import { colours, eventually, openSample } from "./util";

// The only theme that comes with VS Code and doesn't ask for semantic highlighting.
const THEME = "Default High Contrast Light";
const FUNCTION = "rgb(94, 44, 188)";
const PLAIN = "rgb(41, 41, 41)";
const SETTING = "editor.semanticHighlighting.enabled";

function setTheme(value: string | undefined): Thenable<void> {
  return vscode.workspace
    .getConfiguration("workbench")
    .update("colorTheme", value, vscode.ConfigurationTarget.Global);
}

function setHighlighting(value: string | undefined): Thenable<void> {
  return vscode.workspace
    .getConfiguration("", { languageId: "tcl" })
    .update(SETTING, value, vscode.ConfigurationTarget.Global, true);
}

/** Waits until the names in `expected` have the colours there. */
async function shows(expected: Record<string, string>): Promise<void> {
  let last = {};
  try {
    await eventually("the colours", async () => {
      const pieces = await colours();
      last = Object.fromEntries(
        Object.keys(expected).map((name) => [
          name,
          pieces.find((piece) => piece.text.trim() === name)?.colour,
        ]),
      );
      return Object.entries(expected).every(([name, colour]) => last[name as never] === colour);
    });
  } catch (error) {
    assert.deepEqual(last, expected);
    throw error;
  }
}

describe("a call of a proc from another file", () => {
  let document: vscode.TextDocument;

  before(async () => {
    await setTheme(THEME);
    document = await openSample("call.tcl");
  });

  after(async () => {
    await setHighlighting(undefined);
    await setTheme(undefined);
  });

  it("has the server's function token", async () => {
    await eventually("the token", async () => {
      const [legend, tokens] = await Promise.all([
        vscode.commands.executeCommand<vscode.SemanticTokensLegend | undefined>(
          "vscode.provideDocumentSemanticTokensLegend",
          document.uri,
        ),
        vscode.commands.executeCommand<vscode.SemanticTokens | undefined>(
          "vscode.provideDocumentSemanticTokens",
          document.uri,
        ),
      ]);
      let line = 0;
      let start = 0;
      for (let i = 0; i < (tokens?.data.length ?? 0); i += 5) {
        const [lines = 0, chars = 0, length = 0, type = 0] = tokens?.data.slice(i, i + 5) ?? [];
        start = lines === 0 ? start + chars : chars;
        line += lines;
        const text = document.getText(new vscode.Range(line, start, line, start + length));
        if (text === "shared") {
          return legend?.tokenTypes[type] === "function";
        }
      }
      return false;
    });
  });

  it("has its colour in a theme that doesn't ask for it", () =>
    shows({ shared: FUNCTION, nobody_defines_this: PLAIN }));

  it("has none when the setting leaves it to the theme", async () => {
    await setHighlighting("configuredByTheme");
    await shows({ shared: PLAIN, nobody_defines_this: PLAIN });
    await setHighlighting(undefined);
    await shows({ shared: FUNCTION, nobody_defines_this: PLAIN });
  });
});
