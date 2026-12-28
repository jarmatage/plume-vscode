// Puts the plume that server.json pins into server/plume, and the licences of
// what is linked into it beside it, or fails and leaves neither there, so that
// no other one can be packaged.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const TARGET = "plume-x86_64-unknown-linux-musl";
const PROGRAM = "server/plume";
const LICENCES = "THIRD-PARTY-LICENSES.txt";
const MADE = [PROGRAM, `server/${LICENCES}`];

let archive;
try {
  remove();
  const { version, sha256 } = JSON.parse(readFileSync("server.json", "utf8"));
  mkdirSync("server", { recursive: true });
  archive = `server/${version}.tar.gz`;
  if (!existsSync(archive) || checksum(archive) !== sha256) {
    download(version, archive);
  }
  const found = checksum(archive);
  if (found !== sha256) {
    throw new Error(`server.json expects the sha256 ${sha256} of plume ${version}, found ${found}`);
  }
  for (const path of MADE) {
    writeFileSync(path, run("tar", ["-xzOf", archive, `${TARGET}/${basename(path)}`]));
  }
  chmodSync(PROGRAM, 0o755); // Whatever the umask is.
  const output = run(PROGRAM, ["--version"]).toString().trim();
  if (output !== `plume ${version}`) {
    throw new Error(`server.json expects "plume ${version}", and the program says "${output}"`);
  }
  console.log(`${PROGRAM} is plume ${version}`);
} catch (error) {
  remove();
  if (archive !== undefined) {
    rmSync(archive, { force: true });
  }
  console.error(error.message.trim().replace(/\s*\n\s*/g, " "));
  process.exitCode = 1;
}

function remove() {
  for (const path of MADE) {
    rmSync(path, { recursive: true, force: true });
  }
}

function checksum(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function download(version, path) {
  console.log(`downloading plume ${version}`);
  const url = `https://github.com/jarmatage/plume/releases/download/v${version}/${TARGET}.tar.gz`;
  try {
    run("curl", ["-fsSL", "--retry", "3", "-o", path, url]);
  } catch (error) {
    throw new Error(`plume ${version} can't be downloaded: ${error.message}`);
  }
}

/** The output of a command; a failure has its errors in the message. */
function run(command, args) {
  try {
    return execFileSync(command, args, {
      maxBuffer: 1 << 30,
      stdio: ["ignore", "pipe", "pipe"],
      timeout: 300_000,
    });
  } catch (error) {
    const reason = error.code === "ENOENT" ? "there is no such program" : error.stderr?.toString();
    throw new Error(`${command} failed: ${reason || error.message}`);
  }
}
