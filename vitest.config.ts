import { defineConfig } from 'vitest/config'
import solid from 'vite-plugin-solid'

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'server',
          environment: 'node',
          include: [
            'tests/unit/server/**/*.test.ts',
            'tests/unit/scripts/**/*.test.ts',
            'tests/integration/**/*.test.ts',
          ],
        },
      },
      {
        plugins: [solid()],
        test: {
          name: 'client',
          environment: 'jsdom',
          include: ['tests/unit/{gateway,state,lib,ui}/**/*.test.{ts,tsx}'],
        },
      },
    ],
  },
})
