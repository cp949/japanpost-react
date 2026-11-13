/** oxlint의 브라우저 호환성 조기 경고 적용 범위를 검증한다. */
import { execFile } from "node:child_process";
import {
  copyFile,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";

import { afterAll, beforeAll, describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const oxlintBin = path.join(repoRoot, "node_modules/.bin/oxlint");
const execFileAsync = promisify(execFile);
let isolatedRepoRoot: string;

interface OxlintDiagnostic {
  code: string;
  severity: string;
  filename: string;
}

interface OxlintConfig {
  overrides?: { files: string[]; rules?: Record<string, unknown> }[];
}

/** 격리된 저장소에 워크스페이스 패키지를 만든다. */
async function createWorkspace(
  workspaceDir: string,
  packageJson: Record<string, unknown>,
) {
  const absoluteDir = path.join(isolatedRepoRoot, workspaceDir);

  await mkdir(path.join(absoluteDir, "src"), { recursive: true });
  await writeFile(
    path.join(absoluteDir, "package.json"),
    JSON.stringify({ private: true, ...packageJson }),
  );
  await writeFile(
    path.join(absoluteDir, "src/__compat-probe.ts"),
    "export const tail = [1, 2].at(-1);\n",
  );
}

/** 격리된 저장소에서 oxlint를 실행하고 compat 진단만 반환한다. */
async function lintCompatDiagnostics(): Promise<OxlintDiagnostic[]> {
  // 경고만 있으면 종료 코드 0이므로 JSON 출력만 읽는다.
  const { stdout } = await execFileAsync(
    oxlintBin,
    ["--format=json", "apps", "packages"],
    { cwd: isolatedRepoRoot },
  );
  const { diagnostics } = JSON.parse(stdout) as {
    diagnostics: OxlintDiagnostic[];
  };

  return diagnostics.filter(
    (diagnostic) => diagnostic.code === "compat(compat)",
  );
}

beforeAll(async () => {
  isolatedRepoRoot = await mkdtemp(
    path.join(tmpdir(), "japanpost-oxlint-compat-"),
  );

  await copyFile(
    path.join(repoRoot, ".oxlintrc.json"),
    path.join(isolatedRepoRoot, ".oxlintrc.json"),
  );
  await symlink(
    path.join(repoRoot, "node_modules"),
    path.join(isolatedRepoRoot, "node_modules"),
    "junction",
  );
  await writeFile(
    path.join(isolatedRepoRoot, "package.json"),
    JSON.stringify({ private: true, type: "module" }),
  );

  await createWorkspace("packages/japanpost-react", {
    name: "compat-fixture-with-browserslist",
    browserslist: ["chrome >= 80"],
  });
  await createWorkspace("apps/demo", {
    name: "compat-fixture-without-browserslist",
  });
});

afterAll(async () => {
  await rm(isolatedRepoRoot, { recursive: true, force: true });
});

describe("oxlint 브라우저 호환성 조기 경고", () => {
  it("browserslist가 있는 패키지의 Chrome 80 미지원 API를 경고한다", async () => {
    const diagnostics = await lintCompatDiagnostics();
    const matched = diagnostics.filter((diagnostic) =>
      diagnostic.filename.startsWith("packages/japanpost-react/"),
    );

    expect(matched).toHaveLength(1);
    expect(matched[0]?.severity).toBe("warning");
  });

  it("browserslist가 없는 app에는 compat 규칙을 적용하지 않는다", async () => {
    const diagnostics = await lintCompatDiagnostics();
    const matched = diagnostics.filter((diagnostic) =>
      diagnostic.filename.startsWith("apps/demo/"),
    );

    expect(matched).toHaveLength(0);
  });

  it("browserslist가 있는 모든 워크스페이스 패키지가 .oxlintrc.json의 compat override에 포함된다", async () => {
    const config = JSON.parse(
      await readFile(path.join(repoRoot, ".oxlintrc.json"), "utf8"),
    ) as OxlintConfig;
    const compatFiles = (config.overrides ?? [])
      .filter((override) => override.rules && "compat/compat" in override.rules)
      .flatMap((override) => override.files);
    const expected: string[] = [];

    for (const rootDir of ["packages", "apps"]) {
      const entries = await readdir(path.join(repoRoot, rootDir), {
        withFileTypes: true,
      });

      for (const entry of entries) {
        if (!entry.isDirectory()) continue;

        const packageJsonPath = path.join(
          repoRoot,
          rootDir,
          entry.name,
          "package.json",
        );
        const packageJson = JSON.parse(
          await readFile(packageJsonPath, "utf8").catch(() => "{}"),
        ) as { browserslist?: string[] };

        if (packageJson.browserslist?.length) {
          expected.push(`${rootDir}/${entry.name}/src/**/*.{ts,tsx}`);
        }
      }
    }

    expect(expected.length).toBeGreaterThan(0);
    expect(compatFiles.sort()).toEqual(expected.sort());
  });
});
