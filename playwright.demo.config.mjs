import {defineConfig} from '@playwright/test';

// Open the real, self-contained report from disk. No Vite or HTTP server.
export default defineConfig({
  testDir: './tests/demo-browser',
  workers: 1,
  retries: 0,
  timeout: 30000,
  reporter: [['list'], ['json', {outputFile:'qa-local/demo-browser-results.json'}]],
  use: {headless:true, screenshot:'only-on-failure', trace:'retain-on-failure'},
  projects: ['chromium','firefox','webkit'].map(browserName=>({name:browserName,use:{browserName}})),
});
