import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // 端到端测试的沙箱与报告
    ".e2e/**",
    "playwright-report/**",
    "test-results/**",
    // 由 npm run gen:api 从后端接口文档生成的类型
    "src/lib/api-schema.d.ts",
    // 由 npm run tarot:cards 按牌面图片生成的索引
    "src/features/tarot/card-art.generated.ts",
  ]),
]);

export default eslintConfig;
