import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { basename, join } from "node:path";
import { describe, test } from "node:test";
import { createOnigScanner, createOnigString, loadWASM } from "vscode-oniguruma";
import { INITIAL, Registry } from "vscode-textmate";
import manifest from "../../package.json";
import tcl from "../../syntaxes/tcl.tmLanguage.json";

// Tokenizes with the libraries that VS Code itself uses. Run by `just test`,
// so the current directory is the repository.
const SAMPLES = "test/grammar";
const COMMENT = "comment.line.number-sign.tcl";
const STRING = "string.quoted.double.tcl";

interface Token {
  text: string;
  start: number;
  /** Without `source.tcl`, which every token has. */
  scopes: string[];
}

const registry = new Registry({
  onigLib: loadWASM(readFileSync("node_modules/vscode-oniguruma/release/onig.wasm")).then(() => ({
    createOnigScanner,
    createOnigString,
  })),
  loadGrammar: async () => ({ ...tcl, repository: tcl.repository as never }),
});
const loading = registry.loadGrammar("source.tcl");

/** The tokens of each line of `text`. */
async function tokenize(text: string): Promise<Token[][]> {
  const grammar = await loading;
  assert.ok(grammar);
  let stack = INITIAL;
  return text.split("\n").map((line) => {
    const result = grammar.tokenizeLine(line, stack);
    stack = result.ruleStack;
    return result.tokens.map(({ startIndex, endIndex, scopes }) => ({
      text: line.slice(startIndex, endIndex),
      start: startIndex,
      scopes: scopes.slice(1),
    }));
  });
}

/** What of `text` has `scope`: the joined text of each line that has any. */
async function scoped(text: string, scope: string): Promise<string[]> {
  return (await tokenize(text))
    .map((line) =>
      line
        .filter((token) => token.scopes.includes(scope))
        .map((token) => token.text)
        .join(""),
    )
    .filter((part) => part !== "");
}

test("the manifest names the grammar", () => {
  const [grammar] = manifest.contributes.grammars;
  assert.equal(grammar?.language, "tcl");
  assert.equal(grammar?.scopeName, tcl.scopeName);
  assert.deepEqual(JSON.parse(readFileSync(grammar?.path ?? "", "utf8")), tcl);
});

describe("the snapshot of", () => {
  for (const file of readdirSync(SAMPLES).filter((name) => name.endsWith(".tcl"))) {
    test(basename(file, ".tcl"), async (t) => {
      const text = readFileSync(join(SAMPLES, file), "utf8").trimEnd();
      const lines = text.split("\n");
      const snapshot = (await tokenize(text)).flatMap((tokens, i) => [
        `>${lines[i]}`,
        ...tokens
          .filter((token) => token.scopes.length > 0)
          .map(({ text, start, scopes }) => {
            const mark = " ".repeat(start) + "^".repeat(Math.max(text.length, 1));
            return ` ${mark} ${scopes.join(" ")}`;
          }),
      ]);
      t.assert.fileSnapshot(`${snapshot.join("\n")}\n`, join(SAMPLES, `${file}.snap`), {
        serializers: [(value) => value],
      });
    });
  }
});

describe("no comment", () => {
  for (const [where, text] of [
    ["inside a word", "set a a#b"],
    ["after a brace without a space", "set a {#ff0000}"],
    ["in a string", 'puts "a # b"'],
    ["when it is escaped", "\\# a"],
    ["at the start of a continued line", "foo a \\\n    # b"],
    ["at the very start of a continued line", "foo a \\\n# b"],
  ] as const) {
    test(where, async () => assert.deepEqual(await scoped(text, COMMENT), []));
  }
});

describe("a comment", () => {
  for (const [where, text, expected] of [
    ["after a semicolon", "set a 1 ;# b", ["# b"]],
    ["after a brace and a space", "proc f {} { # b", ["# b"]],
    ["on the line after its continued one", "# a \\\n  b\nset c 1", ["# a \\", "  b"]],
    ["only up to an even number of backslashes", "# a \\\\\nset c 1", ["# a \\\\"]],
  ] as const) {
    test(where, async () => {
      const found = await scoped(text, COMMENT);
      assert.deepEqual(
        found.map((part) => part.trim()),
        expected.map((part) => part.trim()),
      );
    });
  }
});

test("a continued line starts with no keyword", async () => {
  for (const text of ["foo a \\\nif b", "foo a \\\n    if b", "foo a \\\n::if b"]) {
    assert.deepEqual(await scoped(text, "keyword.control.tcl"), []);
  }
});

test("a brace in a string doesn't end the braced word around it", async () => {
  assert.deepEqual(await scoped('f { "}" }', STRING), ['"}"']);
});

describe("no string is opened by", () => {
  for (const text of [
    'string map {{"} x} $a',
    'string trim $x { "}',
    `string trim $x {"'}`,
    'regexp {foo="} $x',
    'regexp {":\\s*[\\{\\[]} $x',
    'regexp {="([^"]*) "} $x',
    'puts a"b',
    'regexp {[^"]+} $a',
  ]) {
    test(text, async () => assert.deepEqual(await scoped(`${text}\nputs a`, STRING), []));
  }
});
