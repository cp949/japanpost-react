import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const pnpm = process.env.npm_execpath;
if (!pnpm) {
  throw new Error("Run pnpm test:package:consumer from the workspace root.");
}

const repoRoot = resolve(import.meta.dirname, "..");
const fixtureDir = new URL(
  "../tests/workspace/fixtures/packed-consumer/",
  import.meta.url,
);
const packageName = "@cp949/japanpost-react";
const { packageManager, devDependencies } = JSON.parse(
  readFileSync(join(repoRoot, "package.json"), "utf8"),
);
const requireFromPackage = createRequire(
  join(repoRoot, "packages/japanpost-react/package.json"),
);
const { version: jsdom } = requireFromPackage("jsdom/package.json");
const reactVersions = [
  { react: "18.3.1", reactTypes: "18.3.33", reactDomTypes: "18.3.7" },
  { react: "19.3.1", reactTypes: "19.3.4", reactDomTypes: "19.3.0" },
];

function runPnpm(args, cwd = repoRoot) {
  execFileSync(pnpm, args, { cwd, stdio: "inherit" });
}

const tempDir = mkdtempSync(join(tmpdir(), "japanpost-react-consumer-"));
const tarball = "japanpost-react.tgz";

try {
  runPnpm(["--filter", packageName, "build"]);
  runPnpm(["--filter", packageName, "pack", "--out", join(tempDir, tarball)]);

  for (const { react, reactTypes, reactDomTypes } of reactVersions) {
    console.log(`Testing the packed package with React ${react}`);
    const cwd = join(tempDir, `react-${react}`);
    mkdirSync(cwd);
    for (const file of ["consumer.tsx", "smoke.mjs"]) {
      copyFileSync(new URL(file, fixtureDir), join(cwd, file));
    }

    const manifest = {
      private: true,
      type: "module",
      packageManager,
      dependencies: {
        [packageName]: `file:../${tarball}`,
        react,
        "react-dom": react,
      },
      devDependencies: {
        "@types/react": reactTypes,
        "@types/react-dom": reactDomTypes,
        jsdom,
        typescript: devDependencies.typescript,
      },
    };
    writeFileSync(join(cwd, "package.json"), JSON.stringify(manifest, null, 2));

    runPnpm(
      [
        "--ignore-workspace",
        "install",
        "--no-frozen-lockfile",
        "--strict-peer-dependencies",
      ],
      cwd,
    );
    runPnpm(
      [
        "--ignore-workspace",
        "exec",
        "tsc",
        "--noEmit",
        "--strict",
        "--target",
        "ES2022",
        "--module",
        "NodeNext",
        "--jsx",
        "react-jsx",
        "consumer.tsx",
      ],
      cwd,
    );
    execFileSync(process.execPath, ["smoke.mjs"], { cwd, stdio: "inherit" });
  }
} finally {
  rmSync(tempDir, { recursive: true, force: true });
}
