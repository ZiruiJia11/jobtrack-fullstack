import { defineConfig, devices } from "@playwright/test";

import { APP_PORT, SUPABASE_PORT } from "./e2e/settings";

const supabaseUrl = `http://127.0.0.1:${SUPABASE_PORT}`;

export default defineConfig({
  testDir: "e2e",
  // The tests share one database.
  workers: 1,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"], ["html", { open: "never" }]] : "list",
  use: {
    baseURL: `http://127.0.0.1:${APP_PORT}`,
    // Playwright waits for covered controls. Messages last 5 to 8 seconds, so a
    // button hidden behind one should fail instead of slowly passing.
    actionTimeout: 4_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "desktop", use: devices["Desktop Chrome"] },
    { name: "mobile", use: devices["Pixel 7"] },
  ],
  webServer: [
    {
      command: "node --import tsx e2e/supabase.mts",
      url: `${supabaseUrl}/ready`,
      timeout: 60_000,
    },
    {
      // The public settings are built into the page, so it needs its own build.
      command: `npm run build && npm start -- --port ${APP_PORT}`,
      url: `http://127.0.0.1:${APP_PORT}`,
      timeout: 300_000,
      // Set here so a developer's .env.local can never point the tests at real
      // services: these values win over env files.
      env: {
        NEXT_PUBLIC_SUPABASE_URL: supabaseUrl,
        NEXT_PUBLIC_SUPABASE_ANON_KEY: "browser-test-public-key",
        SUPABASE_SERVICE_ROLE_KEY: "browser-test-service-key",
        JOBTRACK_ADMIN_EMAILS: "owner@example.com",
        AI_ASSISTANT_ENABLED: "false",
        OPENAI_API_KEY: "",
        CRON_SECRET: "",
      },
    },
  ],
});
