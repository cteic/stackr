import { base } from '@stackr/eslint-config/base';
export default [
  ...base,
  {
    files: ['src/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@stackr/agent-payments',
                '@stackr/agent-payments/**',
                '**/agent-payments/**',
              ],
              message: 'The read-only collector must never import the payment controller.',
            },
          ],
        },
      ],
    },
  },
];
