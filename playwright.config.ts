import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
// Set E2E_BASE_URL to run the same tests against a deployed site (e.g. a Cloudflare preview).
const deployedUrl = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: 'tests/e2e',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: deployedUrl ?? `http://localhost:${PORT}`,
    trace: 'retain-on-failure',
    // WebGL for the map in headless Chrome (software rendering).
    launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] },
  },
  // Mobile first: the app is used on phones on campus.
  projects: [{ name: 'mobile-chrome', use: { ...devices['Pixel 7'] } }],
  webServer: deployedUrl
    ? undefined
    : {
        // Test the production build, as users get it.
        command: `npm run build && npx vite preview --port ${PORT} --strictPort`,
        url: `http://localhost:${PORT}`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
      },
});
