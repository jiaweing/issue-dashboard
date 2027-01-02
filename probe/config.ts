import { defineConfig } from "@playwright/test"
export default defineConfig({ testDir: ".", reporter: "list", timeout: 240_000, use: { baseURL: "https://issues.jiaweing.com", channel: "chrome", serviceWorkers: "block" } })
