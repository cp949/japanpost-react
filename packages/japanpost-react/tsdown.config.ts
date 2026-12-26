import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadBaseline } from "@repo/browser-baseline";
import { defineConfig, type UserConfig } from "tsdown";

const packageDir = path.dirname(fileURLToPath(import.meta.url));
const target = loadBaseline(packageDir).esbuildTarget;

const shared = {
  deps: {
    neverBundle: [
      "react",
      "react-dom",
      "react/jsx-runtime",
      "react/jsx-dev-runtime",
    ],
  },
  dts: true,
  format: "esm",
  outExtensions: () => ({ js: ".es.js", dts: ".d.ts" }),
  platform: "browser",
  // 브라우저 호환성 검사는 .map을 읽고, npm 배포에는 맵을 넣지 않는다.
  sourcemap: "hidden",
  target,
  tsconfig: "tsconfig.src.json",
} satisfies UserConfig;

export default defineConfig([
  { ...shared, entry: { index: "src/index.ts" } },
  {
    ...shared,
    entry: { client: "src/client.ts" },
    clean: false,
    banner: { js: '"use client";' },
  },
]);
