import { FlatCompat } from "@eslint/eslintrc";

const compat = new FlatCompat({
  baseDirectory: import.meta.dirname,
});

const config = [
  // F-07 (QA Gate 2): jangan lint output build / file hasil generate.
  { ignores: [".next/**", "node_modules/**", "next-env.d.ts"] },
  ...compat.extends("next/core-web-vitals", "next/typescript"),
  {
    rules: {
      // TypeScript strict: tanpa `any` tanpa penjelasan (Gate 1 §5.1).
      "@typescript-eslint/no-explicit-any": "warn",
    },
  },
];

export default config;
