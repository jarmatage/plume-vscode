import assert from "node:assert/strict";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import { findServer, readVersion, type Server, ServerError } from "../../src/server";

const root = mkdtempSync(join(tmpdir(), "plume test-"));
after(() => rmSync(root, { recursive: true }));

/** Writes a file into `directory` of the temp directory and returns its path. */
function program(directory: string, script: string, mode = 0o755): string {
  mkdirSync(join(root, directory), { recursive: true });
  const path = join(root, directory, "plume");
  writeFileSync(path, `#!/bin/sh\n${script}\n`);
  chmodSync(path, mode);
  return path;
}

/** Matches a `ServerError` whose message has all of `parts`. */
function serverError(...parts: string[]): (error: unknown) => boolean {
  return (error) => {
    assert.ok(error instanceof ServerError);
    for (const part of parts) {
      assert.ok(error.message.includes(part), `"${part}" is not in "${error.message}"`);
    }
    return true;
  };
}

const good = program("good", "echo plume 1.2.3");
const plain = program("plain", "echo plume 1.2.3", 0o644);
const bundled = program("bundled", "echo plume 4.5.6");
const env = { bundled, home: root };

describe("findServer with plume.path", () => {
  test("takes an absolute path", () => {
    assert.deepEqual(findServer(good, env), { command: good, source: "plume.path" });
    assert.equal(findServer(` ${good} `, env).command, good);
  });

  test("expands ~/", () => {
    assert.equal(findServer("~/good/plume", env).command, good);
  });

  // Each of these has a good bundled plume, which must not be used instead.
  for (const [what, setting, reason] of [
    ["a relative path", "good/plume", "absolute path"],
    ["a bare name", "plume", "absolute path"],
    ["another user's home", "~other/plume", "absolute path"],
    ["a missing file", join(root, "none"), "no such file"],
    ["a file below a file", join(good, "plume"), "no such file"],
    ["a directory", join(root, "good"), "not a file"],
    ["a file that isn't executable", plain, "not executable"],
  ] as const) {
    test(`refuses ${what}`, () => {
      assert.throws(() => findServer(setting, env), serverError("plume.path", setting, reason));
    });
  }
});

describe("findServer without plume.path", () => {
  const advice = ["bundled server", "Install the extension again", "plume.path"];

  test("takes the bundled plume, whatever is on PATH", () => {
    const before = process.env.PATH;
    process.env.PATH = join(root, "good");
    try {
      const server = { command: bundled, source: "the bundled server" };
      assert.deepEqual(findServer("", env), server);
      assert.deepEqual(findServer("  ", env), server);
      const missing = join(root, "none");
      assert.throws(
        () => findServer("", { ...env, bundled: missing }),
        serverError(missing, "no such file", ...advice),
      );
    } finally {
      process.env.PATH = before;
    }
  });

  test("says so when the bundled plume can't run", () => {
    assert.throws(
      () => findServer("", { ...env, bundled: plain }),
      serverError(plain, "not executable", ...advice),
    );
  });
});

describe("readVersion", { concurrency: true }, () => {
  const set = (command: string): Server => ({ command, source: "plume.path" });

  test("reads the version, in the given directory", async () => {
    assert.equal(await readVersion(set(good), "/"), "1.2.3");
    const where = program("where", 'echo "plume $(pwd)"');
    assert.equal(await readVersion(set(where), "/usr"), "/usr");
  });

  test("refuses a program that isn't plume", async () => {
    await assert.rejects(readVersion(set("/bin/true"), "/"), serverError("/bin/true", "not plume"));
    const other = program("other", "echo plumed 1.2.3");
    await assert.rejects(readVersion(set(other), "/"), serverError(other, "not plume"));
  });

  test("gives the stderr of one that fails", async () => {
    const failing = program("failing", "echo 'GLIBC_2.39 not found' >&2; exit 1");
    await assert.rejects(
      readVersion(set(failing), "/"),
      serverError(failing, "GLIBC_2.39 not found"),
    );
  });

  test("names where the program comes from", async () => {
    const failing = program("source", "exit 1");
    await assert.rejects(readVersion(set(failing), "/"), serverError("(plume.path)"));
    await assert.rejects(
      readVersion({ command: failing, source: "the bundled server" }, "/"),
      serverError(failing, "(the bundled server)", "Install the extension again", "plume.path"),
    );
  });

  test("gives the reason when it can't be started", async () => {
    const path = join(root, "bad-interpreter");
    writeFileSync(path, "#!/nowhere/sh\n", { mode: 0o755 });
    await assert.rejects(readVersion(set(path), "/"), serverError(path, "ENOENT"));
  });

  test("gives up on one that hangs", async () => {
    const hanging = program("hanging", "sleep 8");
    const start = Date.now();
    await assert.rejects(readVersion(set(hanging), "/"), serverError(hanging, "5 s"));
    assert.ok(Date.now() - start < 7000);
  });
});
