import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import jsdoc from 'eslint-plugin-jsdoc'
import tseslint from 'typescript-eslint'
import { defineConfig, globalIgnores } from 'eslint/config'

// eslint-plugin-jsx-a11y enforces WCAG 2.2 AA accessibility rules at lint time.
// Add `eslint-plugin-jsx-a11y` to devDependencies to activate this config.
let jsxA11y
try {
  jsxA11y = (await import('eslint-plugin-jsx-a11y')).default
} catch {
  // Package not yet installed — skip a11y rules gracefully in environments
  // where only npm ci --ignore-scripts has run. Add the package to unlock.
  jsxA11y = null
}

export default defineConfig([
  // Generated contract bindings and build artifacts - these are auto-generated
  globalIgnores(['dist', 'src/contracts/**', 'src/lib/verification_key_soroban.json']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      js.configs.recommended,
      tseslint.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    plugins: {
      jsdoc,
      ...(jsxA11y ? { 'jsx-a11y': jsxA11y } : {}),
    },
    languageOptions: {
      ecmaVersion: 2020,
      globals: globals.browser,
    },
    rules: {
      // ZV-130: no user-controlled HTML bypasses SafeMarkdown/Trusted Types.
      // Apply these rules to both production sources and future components.
      'no-restricted-syntax': [
        'error',
        { selector: 'JSXAttribute[name.name="dangerouslySetInnerHTML"]', message: 'Use SafeMarkdown; raw HTML rendering is forbidden.' },
        { selector: 'AssignmentExpression[left.property.name="innerHTML"]', message: 'Raw innerHTML sinks are forbidden.' },
        { selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]', message: 'Raw HTML insertion is forbidden.' },
      ],
      // Type safety: warn on explicit any to encourage proper typing
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      // React hooks: keep exhaustive-deps enabled to catch stale closure bugs
      'react-hooks/exhaustive-deps': 'warn',
      // JSDoc: check that existing doc comments are valid
      'jsdoc/check-param-names': 'warn',
      'jsdoc/check-tag-names': 'warn',
      'jsdoc/check-types': 'warn',
      'jsdoc/valid-types': 'warn',
      // ── WCAG 2.2 AA Accessibility rules (jsx-a11y) ──────────────────────
      // These rules are errors; violations must be fixed or documented as
      // exceptions in docs/ACCESSIBILITY.md before merging.
      ...(jsxA11y ? {
        'jsx-a11y/alt-text': 'error',
        'jsx-a11y/anchor-is-valid': 'error',
        'jsx-a11y/aria-props': 'error',
        'jsx-a11y/aria-proptypes': 'error',
        'jsx-a11y/aria-role': 'error',
        'jsx-a11y/aria-unsupported-elements': 'error',
        'jsx-a11y/click-events-have-key-events': 'error',
        'jsx-a11y/heading-has-content': 'error',
        'jsx-a11y/html-has-lang': 'error',
        'jsx-a11y/img-redundant-alt': 'warn',
        'jsx-a11y/interactive-supports-focus': 'error',
        'jsx-a11y/label-has-associated-control': 'error',
        'jsx-a11y/mouse-events-have-key-events': 'error',
        'jsx-a11y/no-access-key': 'error',
        'jsx-a11y/no-autofocus': 'warn',
        'jsx-a11y/no-distracting-elements': 'error',
        'jsx-a11y/no-interactive-element-to-noninteractive-role': 'error',
        'jsx-a11y/no-noninteractive-element-interactions': 'error',
        'jsx-a11y/no-noninteractive-tabindex': 'error',
        'jsx-a11y/no-redundant-roles': 'warn',
        'jsx-a11y/role-has-required-aria-props': 'error',
        'jsx-a11y/role-supports-aria-props': 'error',
        'jsx-a11y/scope': 'error',
        'jsx-a11y/tabindex-no-positive': 'error',
      } : {}),
    },
  },
])
