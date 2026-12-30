import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

/**
 * UI Contract Locks 1 & 2 (Jasvi-Admin v2 GEMINI.md):
 * - Lock 1: Zero Color Leaks in src/features/** (no hex, rgb/hsl, inline style={{}}, or raw Tailwind palette classes)
 * - Lock 2: Zero Raw HTML Controls in src/features/** (no <button>, <input>, <select>, <textarea>, <table>)
 */
const RAW_PALETTE_REGEX =
  /\b(?:bg|text|border|ring|fill|stroke|from|via|to)-(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3}\b/;
const COLOR_LITERAL_REGEX = /(?:#[0-9a-fA-F]{3,8}\b|\b(?:rgb|rgba|hsl|hsla)\s*\()/;

const bannedFeatureControls = ['button', 'input', 'select', 'textarea', 'table'];

export default tseslint.config(
  { ignores: ['dist', 'src/core/api/generated/**'] },
  {
    extends: [js.configs.recommended, ...tseslint.configs.strict],
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    files: ['src/features/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...bannedFeatureControls.map((tag) => ({
          selector: `JSXOpeningElement[name.name='${tag}']`,
          message: `UI Lock 2: Raw <${tag}> is forbidden in src/features/. Use src/components/erp/ wrappers.`,
        })),
        {
          selector: "JSXAttribute[name.name='style']",
          message: 'UI Lock 1: Inline style={{}} is forbidden in src/features/. Use semantic CSS tokens or component props.',
        },
        {
          selector: `Literal[value=/${COLOR_LITERAL_REGEX.source}/]`,
          message: 'UI Lock 1: Hardcoded color literal (#hex/rgb/hsl) is forbidden in src/features/.',
        },
        {
          selector: `TemplateElement[value.raw=/${COLOR_LITERAL_REGEX.source}/]`,
          message: 'UI Lock 1: Hardcoded color literal (#hex/rgb/hsl) is forbidden in src/features/.',
        },
        {
          selector: `Literal[value=/${RAW_PALETTE_REGEX.source}/]`,
          message: 'UI Lock 1: Raw Tailwind palette class is forbidden in src/features/. Use semantic tokens.',
        },
        {
          selector: `TemplateElement[value.raw=/${RAW_PALETTE_REGEX.source}/]`,
          message: 'UI Lock 1: Raw Tailwind palette class is forbidden in src/features/. Use semantic tokens.',
        },
      ],
    },
  }
);
