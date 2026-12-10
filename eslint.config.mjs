import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  {
    // Every <img> in this app shows a blob:/data: URL generated in the browser (camera frames,
    // QR codes, local strips); next/image cannot optimise those.
    rules: { "@next/next/no-img-element": "off" },
  },
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "playwright-report/**", "test-results/**",
    // Vendored React Bits components (reactbits.dev), kept as published.
    "src/components/reactbits/**"]),
]);

export default eslintConfig;
