import { features } from '@stackr/eslint-config';
export default [
  ...features,
  {
    files: ['src/**/*.ts'],
    ignores: ['src/**/*.test.ts'],
    rules: {
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'ImportDeclaration[source.value=/^[^.]/], ExportNamedDeclaration[source.value=/^[^.]/], ExportAllDeclaration[source.value=/^[^.]/], ImportExpression, CallExpression[callee.name="require"]',
          message:
            'Payment activity is a dependency-free read-only domain: import only local modules.',
        },
      ],
      'no-restricted-globals': [
        'error',
        'fetch',
        'WebSocket',
        'window',
        'document',
        'localStorage',
        'sessionStorage',
        'navigator',
        'XMLHttpRequest',
      ],
    },
  },
];
