import { defineConfig } from "vite-plus";

export default defineConfig({
  staged: {
    "*": "vp check --fix",
  },
  lint: {
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: { "vite-plus/prefer-vite-plus-imports": "error" },
    // svelte-check and tsc own type checking; typeCheck here flags files outside their projects
    options: { typeAware: true },
  },
  fmt: {
    // matches the existing style: 2 spaces, double quotes, semicolons, LF, UTF-8
    useTabs: false,
    tabWidth: 2,
    singleQuote: false,
    endOfLine: "lf",
    sortPackageJson: false,
    svelte: {},
    ignorePatterns: [
      "pnpm-lock.yaml",
      "apps/ecc/static/**",
      "apps/ecc/build/**",
      "**/.svelte-kit/**",
      "**/.netlify/**",
      "packages/lexicons/generated/**",
      "packages/firestore/fixtures/**",
      ".pnpmfile.cjs",
    ],
  },
  run: {
    cache: true,
  },
});
