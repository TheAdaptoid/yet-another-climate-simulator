import js from '@eslint/js';
import accessibility from '@htmlacademy/eslint-plugin-jsx-a11y';
import vitest from '@vitest/eslint-plugin';
import { defineConfig, globalIgnores } from 'eslint/config';
import prettier from 'eslint-config-prettier/flat';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import simpleImportSort from 'eslint-plugin-simple-import-sort';
import testingLibrary from 'eslint-plugin-testing-library';
import globals from 'globals';
import tseslint from 'typescript-eslint';

export default defineConfig(
  globalIgnores(['dist/', 'coverage/']),
  {
    linterOptions: { noInlineConfig: true },
    plugins: { 'simple-import-sort': simpleImportSort },
    rules: {
      eqeqeq: 'error',
      'func-style': ['error', 'declaration'],
      'no-duplicate-imports': ['error', { allowSeparateTypeImports: true }],
      'no-nested-ternary': 'error',
      'no-unneeded-ternary': 'error',
      'no-var': 'error',
      'object-shorthand': 'error',
      'one-var': ['error', 'never'],
      'prefer-const': 'error',
      'prefer-template': 'error',
      'simple-import-sort/exports': 'error',
      'simple-import-sort/imports': 'error',
      'no-restricted-syntax': [
        'error',
        {
          selector: 'ImportSpecifier[importKind="type"]',
          message: 'Use a separate import type declaration.',
        },
        {
          selector: 'ExportSpecifier[exportKind="type"]',
          message: 'Use a separate export type declaration.',
        },
        {
          selector: [
            'Identifier[name="useEffect"]',
            'MemberExpression > Literal.property[value="useEffect"]',
            'Property > Literal.key[value="useEffect"]',
            'ImportSpecifier > Literal.imported[value="useEffect"]',
            'ExportSpecifier > Literal.local[value="useEffect"]',
            'MemberExpression > TemplateLiteral.property[expressions.length=0] > TemplateElement[value.cooked="useEffect"]',
          ].join(', '),
          message:
            'Do not use useEffect. Derive values during render or move interaction logic into event handlers.',
        },
      ],
    },
  },
  {
    files: ['**/*.{js,mjs,cjs}'],
    extends: [js.configs.recommended],
    languageOptions: { globals: globals.node },
  },
  {
    files: ['**/*.{ts,tsx,mts,cts}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.strictTypeChecked,
      tseslint.configs.stylisticTypeChecked,
      reactHooks.configs.flat['recommended-latest'],
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/array-type': [
        'error',
        { default: 'array', readonly: 'array' },
      ],
      '@typescript-eslint/ban-ts-comment': [
        'error',
        {
          'ts-check': true,
          'ts-expect-error': true,
          'ts-ignore': true,
          'ts-nocheck': true,
        },
      ],
      '@typescript-eslint/consistent-type-assertions': [
        'error',
        { assertionStyle: 'never' },
      ],
      '@typescript-eslint/consistent-type-definitions': ['error', 'type'],
      '@typescript-eslint/consistent-type-exports': 'error',
      '@typescript-eslint/consistent-type-imports': [
        'error',
        { fixStyle: 'separate-type-imports' },
      ],
      '@typescript-eslint/explicit-module-boundary-types': 'error',
      '@typescript-eslint/naming-convention': [
        'error',
        { selector: 'variable', format: ['camelCase'] },
        { selector: 'function', format: ['camelCase', 'PascalCase'] },
        { selector: 'typeLike', format: ['PascalCase'] },
      ],
      '@typescript-eslint/switch-exhaustiveness-check': 'error',
      'react-hooks/exhaustive-deps': 'error',
    },
  },
  {
    files: ['src/**/*.{ts,tsx}', 'tests/**/*.{ts,tsx}'],
    languageOptions: { globals: globals.browser },
  },
  {
    files: ['src/**/*.{ts,tsx,mts,cts}'],
    rules: {
      'no-restricted-exports': [
        'error',
        {
          restrictDefaultExports: {
            direct: true,
            named: true,
            defaultFrom: true,
            namedFrom: true,
            namespaceFrom: true,
          },
        },
      ],
    },
  },
  {
    files: ['src/**/*.tsx'],
    extends: [accessibility.flatConfigs.strict, reactRefresh.configs.vite],
    rules: {
      // role="img" on the rainfall canvas is the accessible-image pattern for painted graphics; this fork treats a bare canvas as interactive, so allow exactly that pairing.
      'jsx-a11y/no-interactive-element-to-noninteractive-role': [
        'error',
        { canvas: ['img'] },
      ],
    },
  },
  {
    files: ['tests/**/*.test.{ts,tsx}'],
    extends: [testingLibrary.configs['flat/react'], vitest.configs.recommended],
  },
  prettier,
  { rules: { curly: ['error', 'all'], 'prefer-arrow-callback': 'error' } },
);
