import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:4188/",
    channel: process.env.FLYERS_BROWSER_CHANNEL,
  },
  webServer: {
    command: "node --run preview",
    url: "http://127.0.0.1:4188/",
    reuseExistingServer: true,
    timeout: 15000,
  },
});
