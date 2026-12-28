import assert from "node:assert/strict";
import * as vscode from "vscode";
import { eventually } from "./util";

/** Where the cursor is in a text of these tests. */
const CURSOR = "¦";

/** Opens a new document with `text` and the cursor at the mark. */
async function open(text: string): Promise<vscode.TextEditor> {
  const content = text.replace(CURSOR, "");
  const document = await vscode.workspace.openTextDocument({ language: "tcl", content });
  const editor = await vscode.window.showTextDocument(document);
  editor.options = { insertSpaces: true, tabSize: 4 };
  const cursor = document.positionAt(text.indexOf(CURSOR));
  editor.selection = new vscode.Selection(cursor, cursor);
  return editor;
}

/** The text of `editor`, with the mark at the cursor. */
function shown(editor: vscode.TextEditor): string {
  const text = editor.document.getText();
  const cursor = editor.document.offsetAt(editor.selection.active);
  return text.slice(0, cursor) + CURSOR + text.slice(cursor);
}

/**
 * Runs `act` on `before` until it gives `after`: the language configuration and
 * the grammar load some time after the first Tcl file opens. Each try has a new
 * document: tries in the same one can differ, and a wrong rule then passes.
 */
async function becomes(before: string, after: string, act: () => Promise<unknown>): Promise<void> {
  let last = "";
  try {
    await eventually("the text", async () => {
      const editor = await open(before);
      await act();
      last = shown(editor);
      await close();
      return last === after;
    });
  } catch (error) {
    assert.equal(last, after);
    throw error;
  }
}

function close(): Thenable<unknown> {
  return vscode.commands.executeCommand("workbench.action.revertAndCloseActiveEditor");
}

function type(...keys: string[]): () => Promise<void> {
  return async () => {
    for (const text of keys) {
      await vscode.commands.executeCommand("type", { text });
    }
  };
}

function run(command: string): () => Promise<unknown> {
  return async () => vscode.commands.executeCommand(command);
}

describe("editing", () => {
  for (const extension of ["tcl", "tm", "sdc", "upf"]) {
    it(`opens .${extension} as Tcl`, async () => {
      const uri = vscode.Uri.parse(`untitled:/nowhere/a.${extension}`);
      const document = await vscode.workspace.openTextDocument(uri);
      await vscode.window.showTextDocument(document);
      const { languageId } = document;
      await close();
      assert.equal(languageId, "tcl");
    });
  }

  for (const [what, before, after] of [
    ["after an open brace", "proc f {} {¦", "proc f {} {\n    ¦"],
    ["between braces", "proc f {} {¦}", "proc f {} {\n    ¦\n}"],
    ["after a line to continue", "foo a \\¦", "foo a \\\n    ¦"],
    ["after a second one", "foo a \\\n    b \\¦", "foo a \\\n    b \\\n    ¦"],
    ["after the last line of a command", "foo a \\\n    b¦", "foo a \\\n    b\n¦"],
    [
      "between braces on a continued line",
      "if {$a && \\\n    $b} {¦}",
      "if {$a && \\\n    $b} {\n    ¦\n}",
    ],
    [
      "after an open brace on a continued line",
      "if {$a && \\\n    $b} {¦",
      "if {$a && \\\n    $b} {\n    ¦",
    ],
    [
      "after a bracket that ends a command",
      "    set d [f \\\n        a \\\n    ]¦",
      "    set d [f \\\n        a \\\n    ]\n    ¦",
    ],
    [
      "after a bracket on a line to continue",
      "    f [g \\\n        a \\\n    ] \\¦",
      "    f [g \\\n        a \\\n    ] \\\n        ¦",
    ],
    ["in a comment", "    # a \\¦", "    # a \\\n    ¦"],
  ] as const) {
    it(`indents ${what}`, () => becomes(before, after, type("\n")));
  }

  it("puts a closing brace under its command", () =>
    becomes("if 1 {\n    a\n    ¦", "if 1 {\n    a\n}¦", type("}")));

  it("closes quotes and brackets", () => becomes("puts ¦", 'puts "[a¦]"', type('"', "[", "a")));

  it("toggles a comment", async () => {
    const toggle = run("editor.action.commentLine");
    await becomes("    set a 1¦", "    # set a 1¦", toggle);
    await becomes("    # set a 1¦", "    set a 1¦", toggle);
  });

  for (const [what, before, after] of [
    ["skips one that is escaped", "f ¦{ \\} }", "f { \\} ¦}"],
    ["skips one in a string", 'f ¦{ "}" }', 'f { "}" ¦}'],
    ["skips one in a comment", "f ¦{\n    # }\n}", "f {\n    # }\n¦}"],
    ["finds one in a substitution in a string", 'f "[g ¦{a}]"', 'f "[g {a¦}]"'],
  ] as const) {
    it(`matching a brace ${what}`, () =>
      becomes(before, after, run("editor.action.jumpToBracket")));
  }
});
