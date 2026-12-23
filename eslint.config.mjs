import nextVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";
import { defineConfig, globalIgnores } from "eslint/config";

const EFFECT_HOOKS = ["useEffect", "useLayoutEffect", "useInsertionEffect"];

const effectHookImports = {
  name: "react",
  importNames: EFFECT_HOOKS,
  message: "Effects are banned here. Derive the value, or do the work in the event that causes it.",
};

const refuseImports = (...folders) => ({
  "no-restricted-imports": [
    "error",
    {
      paths: [effectHookImports],
      patterns: folders.map((folder) => ({
        group: [`@/lib/${folder}/*`, `**/lib/${folder}/*`, `../${folder}/*`, `../../${folder}/*`],
        message: `Code in lib/${folder} runs somewhere else. Move what both sides need to lib/shared.`,
      })),
    },
  ],
});

export default defineConfig([
  ...nextVitals,
  ...nextTypescript,
  globalIgnores([".next/**", "out/**", "build/**", "next-env.d.ts", "contracts/**", ".tools/**", ".scratch/**", "ui-design/**"]),
  {
    rules: {
      ...refuseImports(),
      "no-restricted-properties": [
        "error",
        ...EFFECT_HOOKS.map((property) => ({ object: "React", property, message: effectHookImports.message })),
      ],
      "id-length": ["error", { min: 2, properties: "never" }],
      "@typescript-eslint/no-explicit-any": "error",
      "@typescript-eslint/ban-ts-comment": ["error", { "ts-expect-error": true }],
    },
  },
  {
    files: ["src/lib/**"],
    rules: {
      "no-restricted-syntax": [
        "error",
        { selector: "ThrowStatement", message: "Return a failure from lib/shared/outcome instead of throwing." },
      ],
    },
  },
  { files: ["src/lib/browser/**", "src/components/**"], rules: refuseImports("server") },
  { files: ["src/lib/server/**"], rules: refuseImports("browser") },
  { files: ["src/lib/shared/**"], rules: refuseImports("server", "browser") },
]);
