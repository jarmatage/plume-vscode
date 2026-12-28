import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { before, test } from "node:test";
import manifest from "../../package.json";

// `just check` tests before it builds.
before(() => execFileSync(process.execPath, ["esbuild.mjs"]));

const settings = manifest.contributes.configuration.properties;

test("a workspace can't choose the program to run until it is trusted", () => {
  assert.equal(settings["plume.path"].scope, "machine-overridable");
  const trust = manifest.capabilities.untrustedWorkspaces;
  assert.equal(trust.supported, "limited");
  assert.deepEqual(trust.restrictedConfigurations, ["plume.path"]);
});

test("the trace levels are those the client library reads", () => {
  assert.deepEqual(settings["plume.trace.server"].enum, ["messages", "compact", "verbose"]);
  assert.equal(settings["plume.trace.server"].default, "messages");
});

test("the API types are those of the oldest supported VS Code", () => {
  assert.equal(manifest.engines.vscode, `^${manifest.devDependencies["@types/vscode"]}`);
});

test("opening a Tcl file starts the extension", () => {
  // VS Code adds this event by itself, but only while the language has a
  // `configuration`, so it stays written out.
  assert.deepEqual(manifest.activationEvents, ["onLanguage:tcl"]);
});

test("the .vsix holds what the extension needs, and nothing else", () => {
  const vsce = ["node_modules/@vscode/vsce/vsce", "ls", "--no-dependencies"];
  const files = execFileSync(process.execPath, vsce, { encoding: "utf8" }).trim().split("\n");
  // Downloaded, so they can be missing here.
  const server = ["server/plume", "server/THIRD-PARTY-LICENSES.txt"];
  const expected = [
    ...server.filter((file) => existsSync(file)),
    "dist/THIRD-PARTY-LICENSES.txt",
    "dist/extension.js",
    "CHANGELOG.md",
    "LICENSE",
    "README.md",
    "icon.png",
    "language-configuration.json",
    "package.json",
    "syntaxes/tcl.tmLanguage.json",
  ];
  assert.deepEqual(files.sort(), expected.sort());
});

test("the .vsix has the licence of every npm package in the bundle", () => {
  // All that is installed for use is bundled, also what comes inside a minified package.
  const { packages } = JSON.parse(readFileSync("package-lock.json", "utf8"));
  const expected = Object.entries<{ dev?: boolean }>(packages)
    .filter(([path, { dev }]) => path !== "" && !dev)
    .map(([path]) => path.replace(/^.*node_modules\//, ""));
  const text = readFileSync("dist/THIRD-PARTY-LICENSES.txt", "utf8");
  const sections = text.split(/^={80}$/m).slice(1);
  const names = sections.map((section) => section.trim().split(/\s/)[0]);
  assert.deepEqual(names.sort(), expected.sort());
  for (const section of sections) {
    assert.match(section, /Permission|permission/);
  }
  // Those of Microsoft's packages name third parties of their own.
  const notices = Object.keys(packages)
    .map((path) => join(path, "thirdpartynotices.txt"))
    .filter((path) => path.includes("vscode-") && existsSync(path) && !packages[dirname(path)].dev);
  assert.ok(notices.length > 0);
  for (const path of notices) {
    assert.ok(text.includes(readFileSync(path, "utf8").trim()), `${path} is missing`);
  }
});

test("a package without a licence file fails the build and leaves no bundle", (t) => {
  const directory = mkdtempSync(join(tmpdir(), "plume build-"));
  t.after(() => rmSync(directory, { recursive: true }));
  const dependency = join(directory, "node_modules", "bare");
  mkdirSync(dependency, { recursive: true });
  mkdirSync(join(directory, "src"));
  writeFileSync(join(directory, "src", "extension.ts"), 'import "bare";\n');
  writeFileSync(join(dependency, "package.json"), '{ "name": "bare", "version": "1.0.0" }');
  writeFileSync(join(dependency, "index.js"), "console.log(1);\n");
  const build = [resolve("esbuild.mjs")];
  const run = () => spawnSync(process.execPath, build, { cwd: directory, encoding: "utf8" });
  const { status, stderr } = run();
  assert.notEqual(status, 0);
  assert.match(stderr, /node_modules\/bare has no licence file/);
  assert.ok(!existsSync(join(directory, "dist")), "a bundle is left");
  writeFileSync(join(dependency, "LICENSE"), "free");
  assert.equal(run().status, 0);
});

test("the README installs this extension", () => {
  const id = `${manifest.publisher}.${manifest.name}`;
  const readme = readFileSync("README.md", "utf8");
  assert.ok(readme.includes(`search for \`${id}\` and install **${manifest.displayName}**`));
  assert.ok(readme.includes(`https://marketplace.visualstudio.com/items?itemName=${id})`));
  assert.ok(readme.includes(`\`${manifest.name}-linux-x64-<version>.vsix\``));
});

test("the icon is a PNG that the Marketplace takes", () => {
  const icon = readFileSync(manifest.icon);
  assert.equal(icon.toString("latin1", 0, 8), "\x89PNG\r\n\x1a\n");
  assert.ok(icon.readUInt32BE(16) >= 128, "too narrow");
  assert.ok(icon.readUInt32BE(20) >= 128, "too low");
});

test("the changelog has the version", () => {
  const [, version] =
    /^## (\S+) - \d{4}-\d\d-\d\d$/m.exec(readFileSync("CHANGELOG.md", "utf8")) ?? [];
  assert.equal(version, manifest.version);
});
