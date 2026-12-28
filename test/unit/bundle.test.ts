import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { after, describe, test } from "node:test";

const TARGET = "plume-x86_64-unknown-linux-musl";
const LICENCES = "THIRD-PARTY-LICENSES.txt";
const script = resolve("scripts/server.mjs");
const root = mkdtempSync(join(tmpdir(), "plume bundle-"));
after(() => rmSync(root, { recursive: true }));

let count = 0;

/** An archive like those of plume's releases, whose program says `version`. */
function release(version: string, licences = true): { path: string; sha256: string } {
  const directory = join(root, `release-${count++}`);
  mkdirSync(join(directory, TARGET), { recursive: true });
  const program = `#!/bin/sh\necho plume ${version}\n`;
  writeFileSync(join(directory, TARGET, "plume"), program, { mode: 0o755 });
  writeFileSync(join(directory, TARGET, "README.md"), "");
  if (licences) {
    writeFileSync(join(directory, TARGET, LICENCES), `licences of ${version}`);
  }
  const path = join(directory, "release.tar.gz");
  execFileSync("tar", ["-czf", path, "-C", directory, TARGET]);
  return { path, sha256: createHash("sha256").update(readFileSync(path)).digest("hex") };
}

/** A checkout that pins `sha256` as 1.2.3, where `curl` downloads the file `offered`. */
function checkout(sha256: string, offered: string) {
  const directory = join(root, `checkout-${count++}`);
  const calls = join(directory, "calls");
  mkdirSync(join(directory, "bin"), { recursive: true });
  mkdirSync(join(directory, "server"));
  writeFileSync(join(directory, "server.json"), JSON.stringify({ version: "1.2.3", sha256 }));
  const curl = `#!/bin/sh
echo "$*" >> "${calls}"
while [ "$1" != -o ]; do shift; done
cat "${offered}" > "$2" || { echo 'curl: (22) 404' >&2; echo 'try again' >&2; exit 22; }
`;
  writeFileSync(join(directory, "bin", "curl"), curl, { mode: 0o755 });
  const program = join(directory, "server", "plume");
  const licences = join(directory, "server", LICENCES);
  const archive = join(directory, "server", "1.2.3.tar.gz");
  return {
    program,
    licences,
    archive,
    downloads: () => (existsSync(calls) ? readFileSync(calls, "utf8").trim().split("\n") : []),
    run: () =>
      spawnSync(process.execPath, [script], {
        cwd: directory,
        encoding: "utf8",
        env: { PATH: `${join(directory, "bin")}:/usr/bin:/bin` },
      }),
    /** Runs it with an old program there, and expects a failure that says `parts`. */
    fails(...parts: string[]) {
      writeFileSync(program, "old");
      writeFileSync(licences, "old");
      const { status, stderr } = this.run();
      assert.equal(status, 1);
      assert.match(stderr, /^[^\n]+\n$/);
      for (const part of parts) {
        assert.ok(stderr.includes(part), `"${part}" is not in "${stderr}"`);
      }
      assert.ok(!existsSync(program), "a program is left");
      assert.ok(!existsSync(licences), "licences are left");
      assert.ok(!existsSync(archive), "an archive is left");
    },
  };
}

describe("scripts/server.mjs", () => {
  const good = release("1.2.3");
  const other = release("4.5.6");

  test("unpacks the pinned program, and downloads it once", () => {
    const it = checkout(good.sha256, good.path);
    for (let i = 0; i < 2; i++) {
      const { status, stderr } = it.run();
      assert.equal(stderr, "");
      assert.equal(status, 0);
      assert.equal(execFileSync(it.program, { encoding: "utf8" }), "plume 1.2.3\n");
      assert.equal(statSync(it.program).mode & 0o777, 0o755);
      assert.equal(readFileSync(it.licences, "utf8"), "licences of 1.2.3");
    }
    const downloads = it.downloads();
    assert.equal(downloads.length, 1);
    const url = `https://github.com/jarmatage/plume/releases/download/v1.2.3/${TARGET}.tar.gz`;
    assert.ok(downloads[0]?.endsWith(` ${url}`), downloads[0]);
  });

  test("refuses an archive with another checksum", () => {
    checkout(good.sha256, other.path).fails(good.sha256, other.sha256);
  });

  test("refuses a program of another version", () => {
    checkout(other.sha256, other.path).fails("plume 1.2.3", "plume 4.5.6");
  });

  test("refuses an archive without the licences", () => {
    const bare = release("1.2.3", false);
    checkout(bare.sha256, bare.path).fails(LICENCES);
  });

  test("gives the reason when the download fails", () => {
    checkout(good.sha256, join(root, "none")).fails("1.2.3", "curl: (22) 404");
  });

  test("replaces a bad archive from an earlier run", () => {
    const it = checkout(good.sha256, good.path);
    writeFileSync(it.archive, "half an arch");
    assert.equal(it.run().status, 0);
    assert.equal(it.downloads().length, 1);
    assert.ok(existsSync(it.program));
  });
});
