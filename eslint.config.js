import gts from 'gts';

const noCommentsPlugin = {
  rules: {
    'no-comments': {
      meta: {
        type: 'suggestion',
        schema: [],
        messages: {
          found:
            'Code comments are not used in this project. Put the meaning into names and structure.',
        },
      },
      create(context) {
        return {
          Program() {
            for (const comment of context.sourceCode.getAllComments()) {
              context.report({loc: comment.loc, messageId: 'found'});
            }
          },
        };
      },
    },
  },
};

export default [
  {
    ignores: ['dist/', 'release/', 'node_modules/', 'console_test.js'],
  },
  ...gts,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: {
      sourceType: 'module',
      ecmaVersion: 2023,
      globals: {console: 'readonly', process: 'readonly'},
    },
  },
  {
    plugins: {crunchydragon: noCommentsPlugin},
    rules: {
      'crunchydragon/no-comments': 'error',
      'n/no-unpublished-import': 'off',
      'n/no-missing-import': 'off',
      'n/no-unsupported-features/node-builtins': 'off',
    },
  },
];
