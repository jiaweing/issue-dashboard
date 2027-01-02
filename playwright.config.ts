import { defineConfig } from "@playwright/test"

// Without BASE_URL the built site is tested. The numbers are made up in both cases, see tests/marquee.spec.ts.
const live = process.env.BASE_URL

export default defineConfig({
  testDir: "tests",
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  reporter: "list",
  timeout: 20_000,
  use: {
    baseURL: live || "http://localhost:4173",
    channel: "chrome",
    bypassCSP: true,
    serviceWorkers: "block",
    // What the live site did, for the issues.
    video: live ? { mode: "on", size: { width: 1440, height: 900 } } : "off",
    trace: "retain-on-failure",
    // The tests pull a scrollbar, and Playwright hides them.
    launchOptions: { ignoreDefaultArgs: ["--hide-scrollbars"] },
  },
  // Recording slows the page down, so what measures its speed is not recorded.
  projects: [
    { name: "pages", grepInvert: /stay smooth/ },
    { name: "speed", grep: /stay smooth/, use: { video: "off" } },
  ],
  webServer: live ? undefined : { command: "bunx vite preview --port 4173 --strictPort", url: "http://localhost:4173" },
})
