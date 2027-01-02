import fs from "node:fs";
import path from "node:path";

import { describe, expect, it } from "vitest";

const repoRoot = path.resolve(import.meta.dirname, "../..");
const rootPackageJsonPath = path.join(repoRoot, "package.json");
const packagePackageJsonPath = path.join(
  repoRoot,
  "packages/japanpost-react/package.json",
);
const releaseItConfigPath = path.join(
  repoRoot,
  "packages/japanpost-react/.release-it.json",
);
const contributingPath = path.join(repoRoot, "CONTRIBUTING.md");
const tsdownConfigPath = path.join(
  repoRoot,
  "packages/japanpost-react/tsdown.config.ts",
);
const syntaxGatePath = path.join(
  repoRoot,
  "packages/browser-baseline/src/syntax-gate.mjs",
);
/**
 * 기준선 리터럴 금지를 강제할 파일 목록이다.
 *
 * 손으로 적은 목록이면 새로 추가된 파일이 조용히 빠진다 — 실제로 check.mjs·
 * report.mjs·bin/browser-baseline.mjs가 그렇게 빠져 있었다. 디렉터리를 훑어
 * 아직 쓰이지 않은 파일까지 자동으로 포함시킨다.
 *
 * 타입 선언(.d.mts)은 실행되지 않으므로 대상이 아니다.
 */
function collectBrowserBaselinePaths(): string[] {
  const packageDir = path.join(repoRoot, "packages/browser-baseline");

  return ["src", "bin"].flatMap((subdir) =>
    fs
      .readdirSync(path.join(packageDir, subdir))
      .filter((name) => name.endsWith(".mjs"))
      .sort()
      .map((name) => path.join(packageDir, subdir, name)),
  );
}

function readPackageJson(packageJsonPath: string): {
  scripts?: Record<string, string>;
  browserslist?: string[];
  packageManager?: string;
  engines?: { node?: string };
} {
  return JSON.parse(fs.readFileSync(packageJsonPath, "utf8")) as {
    scripts?: Record<string, string>;
    browserslist?: string[];
    packageManager?: string;
    engines?: { node?: string };
  };
}

function readText(filePath: string) {
  return fs.readFileSync(filePath, "utf8");
}

/** 기준선을 손으로 적은 리터럴 패턴이다. 예: "es2019", "chrome80" */
const BASELINE_LITERAL = /["'`](es20\d\d|chrome\d+)["'`]/;

/**
 * 워크스페이스를 훑을 때 건너뛸 디렉터리다.
 *
 * .gitignore 대상은 워크스페이스의 일부가 아니므로 전부 뺀다.
 * .claude/worktrees/와 .worktrees/에는 git worktree가 들어설 수 있고, 그 안에는
 * 이 저장소의 사본이 통째로 있다. 빼지 않으면 사본의 package.json까지 순회 대상이
 * 되어 "정본 하나뿐" 같은 불변식이 워크트리를 만든 개발자에게만 실패한다.
 */
const SKIPPED_DIRS = new Set([
  "node_modules",
  "dist",
  ".git",
  ".turbo",
  ".claude",
  ".worktrees",
]);

/** repoRoot 아래의 package.json 경로를 모은다. */
function collectPackageJsonPaths(dir: string, into: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRS.has(entry.name)) {
        collectPackageJsonPaths(path.join(dir, entry.name), into);
      }

      continue;
    }

    if (entry.name === "package.json") {
      into.push(path.join(dir, entry.name));
    }
  }

  return into;
}

/**
 * 정규식 리터럴이 시작될 수 있는 직전 유의 문자다.
 * 이 위치가 아니면 "/"는 나눗셈 연산자로 본다.
 */
const REGEX_ALLOWED_BEFORE = new Set([
  "(",
  ",",
  "=",
  ":",
  "[",
  "!",
  "&",
  "|",
  "?",
  "{",
  "}",
  ";",
  "+",
  "-",
  "*",
  "%",
  "~",
  "^",
  "<",
  ">",
]);

/** 문자열 리터럴 하나의 길이를 잰다. 이스케이프를 건너뛴다. */
function scanString(source: string, start: number): number {
  const quote = source[start];
  let index = start + 1;

  while (index < source.length) {
    const char = source[index];

    if (char === "\\") {
      index += 2;
      continue;
    }

    if (char === quote) {
      return index - start + 1;
    }

    index += 1;
  }

  return index - start;
}

/** 정규식 리터럴 하나의 길이를 잰다. 이스케이프와 문자 클래스를 건너뛴다. */
function scanRegex(source: string, start: number): number {
  let index = start + 1;
  let inClass = false;

  while (index < source.length) {
    const char = source[index];

    if (char === "\\") {
      index += 2;
      continue;
    }

    if (char === "[") {
      inClass = true;
    } else if (char === "]") {
      inClass = false;
    } else if (char === "/" && !inClass) {
      return index - start + 1;
    } else if (char === "\n") {
      break;
    }

    index += 1;
  }

  return index - start;
}

/**
 * 주석을 지운 코드 영역만 돌려준다.
 *
 * 리터럴 금지 검사가 설명용 주석까지 잡으면 오탐이다.
 * 반대로 문자열이나 정규식 안의 "//"를 주석으로 오인하면 그 줄의 코드가 통째로
 * 사라져 진짜 리터럴을 놓치므로, 두 문맥은 건너뛰지 않고 그대로 남긴다.
 *
 * 판정이 모호하지 않은 이유: "//"와 "/*"는 유효한 정규식 시작이 될 수 없다.
 * 빈 정규식과 선행 수량자는 문법 오류이기 때문이다.
 * 따라서 이 둘은 문맥과 무관하게 항상 주석이고, 나머지 "/"만 정규식/나눗셈으로 가른다.
 */
function codeRegionOf(source: string): string {
  let out = "";
  let index = 0;
  let previous = "";

  /** length만큼 코드로 옮기고 직전 유의 문자를 갱신한다. */
  function emit(length: number) {
    const chunk = source.slice(index, index + length);
    const significant = chunk.trimEnd();

    out += chunk;
    index += length;

    if (significant.length > 0) {
      previous = significant[significant.length - 1];
    }
  }

  while (index < source.length) {
    const char = source[index];
    const next = source[index + 1];

    if (char === "/" && next === "/") {
      while (index < source.length && source[index] !== "\n") {
        index += 1;
      }

      continue;
    }

    if (char === "/" && next === "*") {
      const end = source.indexOf("*/", index + 2);
      index = end === -1 ? source.length : end + 2;
      continue;
    }

    if (char === '"' || char === "'" || char === "`") {
      emit(scanString(source, index));
      continue;
    }

    if (
      char === "/" &&
      (previous === "" || REGEX_ALLOWED_BEFORE.has(previous))
    ) {
      emit(scanRegex(source, index));
      continue;
    }

    emit(1);
  }

  return out;
}

describe("repository verification scripts", () => {
  it("exposes the standard repository verification path at the repository root", () => {
    const rootPackageJson = readPackageJson(rootPackageJsonPath);

    expect(rootPackageJson.scripts).toEqual(
      expect.objectContaining({
        test: "node ./scripts/test.mjs",
        "test:package": "pnpm --filter @cp949/japanpost-react test",
        "test:package:consumer": "node ./scripts/test-package-consumer.mjs",
      }),
    );
    expect(rootPackageJson.scripts).not.toHaveProperty("verify:release");
  });

  it("verifies the packed package in CI and before release-it publishes", () => {
    const rootPackageJson = readPackageJson(rootPackageJsonPath);
    const releaseItConfig = JSON.parse(readText(releaseItConfigPath)) as {
      hooks?: Record<string, string>;
    };

    expect(rootPackageJson.scripts).toEqual(
      expect.objectContaining({
        "release-it": "cd packages/japanpost-react && release-it",
      }),
    );
    expect(releaseItConfig.hooks?.["before:init"]).toContain(
      "pnpm lint && pnpm check-types && pnpm test && pnpm build --force && pnpm test:package:consumer",
    );
    expect(
      readText(
        path.join(repoRoot, ".github/workflows/readme-package-check.yml"),
      ),
    ).toContain("run: pnpm test:package:consumer");
  });

  it("브라우저 지원 기준선의 정본은 package.json#browserslist 하나다", () => {
    const tsdownConfig = readText(tsdownConfigPath);
    const syntaxGate = readText(syntaxGatePath);
    const packagePackageJson = readPackageJson(packagePackageJsonPath);

    // 정본. 이 값을 바꾸는 것이 계약을 바꾸는 유일한 방법이어야 한다.
    expect(packagePackageJson.browserslist).toEqual(["chrome >= 80"]);

    // 소비자는 파생만 한다. 리터럴이 다시 들어오면 정본이 둘이 된다.
    // 설명용 주석까지 잡지 않도록 코드 영역만 본다.
    expect(codeRegionOf(tsdownConfig)).toContain("loadBaseline(");
    expect(codeRegionOf(tsdownConfig)).not.toMatch(
      /target\s*=\s*["'`](es|chrome)/,
    );
    expect(codeRegionOf(syntaxGate)).not.toContain("SYNTAX_TARGET");
    expect(codeRegionOf(syntaxGate)).not.toMatch(BASELINE_LITERAL);
  });

  it("browser-baseline 패키지의 module과 CLI 어디에도 기준선 리터럴이 없다", () => {
    // 계약의 Chrome 하한은 loadBaseline이 파생해 minChrome·esbuildTarget으로
    // 흐른다. 판정 module이든 표시 module이든 CLI든, 값을 손으로 적는 순간
    // 정본이 둘이 된다.
    const filePaths = collectBrowserBaselinePaths();

    // 목록이 비면 이 테스트는 아무것도 강제하지 않고 통과한다.
    // 두 디렉터리가 실제로 파일을 냈는지부터 확인한다.
    expect(filePaths.length).toBeGreaterThan(1);
    expect(filePaths.map((filePath) => path.basename(filePath))).toContain(
      "browser-baseline.mjs",
    );

    for (const filePath of filePaths) {
      expect(codeRegionOf(readText(filePath)), filePath).not.toMatch(
        BASELINE_LITERAL,
      );
    }
  });

  it("워크스페이스에서 browserslist를 선언하는 package.json은 정본 하나뿐이다", () => {
    const declaring = collectPackageJsonPaths(repoRoot)
      .filter(
        (filePath) => readPackageJson(filePath).browserslist !== undefined,
      )
      .map((filePath) => path.relative(repoRoot, filePath))
      // tests/workspace/fixtures/browser-baseline/의 fixture package.json들은
      // 검사 대상 packageDir을 흉내 내려고 저마다 browserslist를 선언한다.
      // browserBaselineCheck·browserBaselineGeneric·browserBaselineCli
      // 세 테스트가 이 fixture들을 함께 쓴다. 이 fixture
      // 루트는 pnpm-workspace.yaml의 apps/*·packages/* 글롭에 잡히지 않아
      // 워크스페이스 패키지가 아니므로 이 불변식에서 뺀다. 이 경로 접두만
      // 좁게 제외한다 — SKIPPED_DIRS에 "fixtures"를 넣으면 저장소의 다른
      // fixtures 디렉터리까지 이 불변식에서 통째로 빠진다.
      .filter(
        (relativePath) =>
          !relativePath.startsWith(
            "tests/workspace/fixtures/browser-baseline/",
          ),
      );

    // 정본이 둘이면 파생 경로가 잘못된 디렉터리를 잡아도 조용히 다른 기준선으로 빌드된다.
    expect(declaring).toEqual(["packages/japanpost-react/package.json"]);
  });

  it("tsdown 설정은 설정 파일 위치에서 브라우저 기준선을 읽는다", () => {
    const code = codeRegionOf(readText(tsdownConfigPath));

    expect(code).toContain("fileURLToPath(import.meta.url)");
    expect(code).toContain("loadBaseline(packageDir)");
  });

  it("개발 도구체인은 Node 24와 pnpm 12를 기준으로 한다", () => {
    const rootPackageJson = readPackageJson(rootPackageJsonPath);
    const packagePackageJson = readPackageJson(packagePackageJsonPath);

    expect(rootPackageJson.packageManager).toBe("pnpm@12.31.0");
    expect(rootPackageJson.engines?.node).toBe(">=24.18");
    expect(packagePackageJson.engines?.node).toBe(">=24.18");
  });

  it("CONTRIBUTING이 caniuse-lite 수동 갱신 경로를 안내한다", () => {
    const contributing = readText(contributingPath);

    // 이 저장소에는 Renovate/Dependabot이 없다. 갱신 경로가 문서에만 남는다.
    expect(contributing).toContain("npx update-browserslist-db@latest");
    expect(contributing).toContain("packages/japanpost-react/package.json");
  });

  it("documents which verification entrypoints are cross-platform and which direct script paths remain Bash-only in contributing docs", () => {
    const contributing = readText(contributingPath);

    expect(contributing).toContain(
      "`pnpm test`, `pnpm demo:full`, and `pnpm api:check`",
    );
    expect(contributing).toContain(
      "run through Node-based entrypoints and do not require Bash.",
    );
    expect(contributing).toContain(
      "Direct `scripts/*.sh` execution remains a Bash-only convenience path.",
    );
  });
});

describe("codeRegionOf", () => {
  it("주석 안의 기준선 리터럴은 코드 영역에 남기지 않는다", () => {
    const source = [
      '// 예: "chrome80" -> 80',
      '/* 이전 구현은 "es2019"를 상수로 썼다 */',
      "const target = readTarget();",
    ].join("\n");

    expect(codeRegionOf(source)).not.toMatch(BASELINE_LITERAL);
  });

  it("코드 안의 기준선 리터럴은 그대로 남긴다", () => {
    const source = '// 주석\nconst target = "chrome80";';

    expect(codeRegionOf(source)).toMatch(BASELINE_LITERAL);
  });

  it("문자열 안의 슬래시 두 개를 주석으로 보지 않는다", () => {
    const source =
      'const url = "https://example.com"; const target = "chrome80";';

    expect(codeRegionOf(source)).toMatch(BASELINE_LITERAL);
  });

  it("정규식 리터럴 안의 슬래시 두 개를 주석으로 보지 않는다", () => {
    const source = 'const doubleSlash = /\\/\\//; const target = "chrome80";';

    expect(codeRegionOf(source)).toMatch(BASELINE_LITERAL);
  });
  it("실제 게이트 파일에서 코드는 남기고 주석만 지운다", () => {
    const code = codeRegionOf(readText(syntaxGatePath));

    expect(code).toContain("export async function findFirstSyntaxDivergence");
    expect(code).toContain("HOIST_LINE");
    expect(code).toContain("syntaxTarget.length === 0");
    expect(code).not.toContain("문법 검사 게이트다");
  });
});
