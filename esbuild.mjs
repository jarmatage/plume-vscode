// Bundles the extension into dist/, with the licences of the npm packages in the
// bundle, and with `--tests` the tests into out/.
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { build } from "esbuild";

const tests = process.argv.includes("--tests");
const outdir = tests ? "out" : "dist";
// A test whose source is gone must not run again.
rmSync(outdir, { recursive: true, force: true });

await build({
  entryPoints: tests ? ["test/**/*.test.ts"] : ["src/extension.ts"],
  outdir,
  ...(tests && { outbase: "test" }),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node22",
  external: ["vscode"],
  sourcemap: tests ? "inline" : true,
  logLevel: "warning",
});

if (!tests) {
  try {
    // The source map, since it also names what a package has bundled into itself.
    const { sources } = JSON.parse(readFileSync(join(outdir, "extension.js.map"), "utf8"));
    const paths = sources.map((source) => join(outdir, source));
    writeFileSync(join(outdir, "THIRD-PARTY-LICENSES.txt"), licences(paths));
  } catch (error) {
    // No bundle without its licences, or it could be packaged.
    rmSync(outdir, { recursive: true, force: true });
    throw error;
  }
}

/** The licence texts of the npm packages that the files `paths` belong to. */
function licences(paths) {
  const directories = paths.flatMap(
    // Greedy: a package can have its own node_modules.
    (path) => /^.*node_modules\/(?:@[^/]+\/)?[^/]+/.exec(path) ?? [],
  );
  const texts = [...new Set(directories)].sort().map((directory) => {
    const installed = find(directory);
    const { name, version } = JSON.parse(readFileSync(join(installed, "package.json"), "utf8"));
    const files = readdirSync(installed).sort();
    const licence = files.filter((file) => /^licen[cs]e/i.test(file));
    if (licence.length === 0) {
      throw new Error(`${installed} has no licence file`);
    }
    const notices = files.filter((file) => /^thirdpartynotices/i.test(file));
    const parts = [...licence, ...notices].map((file) =>
      readFileSync(join(installed, file), "utf8").trim(),
    );
    // Another version may be inside a package than the one installed.
    const title = installed === directory ? `${name} ${version}` : name;
    return [title, ...parts].join("\n\n");
  });
  const head = "The npm packages in extension.js, and their licences.";
  return `${[head, ...texts].join(`\n\n${"=".repeat(80)}\n\n`)}\n`;
}

/** Where the package of `directory` is installed: there, or further up as Node looks for it. */
function find(directory) {
  const at = directory.lastIndexOf("node_modules/");
  const name = directory.slice(at + "node_modules/".length);
  let parent = join(directory.slice(0, at));
  for (;;) {
    const candidate = join(parent, "node_modules", name);
    if (existsSync(join(candidate, "package.json"))) {
      return candidate;
    }
    if (parent === ".") {
      throw new Error(`${directory} is in the bundle and isn't installed`);
    }
    parent = dirname(parent);
  }
}
