import globals from 'globals';
export default [
  {
    files: ['js/**/*.js', 'host/**/*.js', 'shared/**/*.js', 'mods/**/*.js', 'tests/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.browser, ...globals.node } },
    rules: {
      'no-undef': 'error',
      'no-dupe-keys': 'error',
      'no-unreachable': 'error',
      'no-duplicate-case': 'error',
    },
  },
];
