import {defineConfig} from 'vitest/config';

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'logic',
          environment: 'node',
          include: ['test/*.test.ts'],
        },
      },
      {
        test: {
          name: 'pages',
          environment: 'happy-dom',
          include: ['test/pages/*.test.ts'],
        },
      },
    ],
  },
});
