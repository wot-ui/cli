// @ts-check
import antfu from '@antfu/eslint-config'

export default antfu(
  {
    type: 'lib',
    pnpm: true,
    ignores: [
      'apps/website/**',
      'skills/**/*.md',
      // Preserve the upstream migration skill metadata and evaluation fixtures as published.
      'skills/{migrate-uni-app-to-x,migrate-wot-ui-to-x}/{agents,evals}/**',
    ],
  },
  {
    rules: {
      'no-console': ['error', { allow: ['warn', 'error'] }],
    },
  },
)
