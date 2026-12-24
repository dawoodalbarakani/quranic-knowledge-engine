export default [
  {
    ignores: ['**/node_modules/**', '**/dist/**', '**/coverage/**', '**/.next/**', '**/.next-*/**']
  },
  {
    files: ['**/*.mjs', '**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: { process: 'readonly', console: 'readonly', URL: 'readonly' }
    },
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }],
      'no-constant-condition': 'error',
      'no-unreachable': 'error'
    }
  }
];
