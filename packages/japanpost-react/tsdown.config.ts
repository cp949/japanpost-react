import path from "node:path";
import { fileURLToPath } from "node:url";

import { defineConfig } from "tsdown";

import { loadBaseline } from "@repo/browser-baseline";

const external = [
  "react",
  "react-dom",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
];

// 설정을 어느 작업 디렉터리에서 실행해도 패키지의 browserslist를 읽는다.
const packageDir = path.dirname(fileURLToPath(import.meta.url));
const target = loadBaseline(packageDir).esbuildTarget;
const tsconfig = "tsconfig.src.json";

export default defineConfig([
  {
    clean: true,
    dts: true,
    entry: { index: "src/index.ts" },
    deps: { neverBundle: external },
    format: ["esm"],
    outDir: "dist",
    outExtensions() {
      return { dts: ".d.ts", js: ".es.js" };
    },
    sourcemap: true,
    target,
    treeshake: true,
    tsconfig,
  },
  {
    clean: false,
    dts: true,
    entry: { client: "src/client.ts" },
    deps: { neverBundle: external },
    format: ["esm"],
    outDir: "dist",
    outExtensions() {
      return { dts: ".d.ts", js: ".es.js" };
    },
    sourcemap: true,
    target,
    treeshake: true,
    tsconfig,
  },
]);
