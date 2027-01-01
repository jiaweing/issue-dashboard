import { useSyncExternalStore } from "react"

export const THEMES = { system: "Same as device", light: "Light", dark: "Dark", black: "Black" }
export const TINTS = { purple: "Purple", blue: "Blue", green: "Green", amber: "Amber", pink: "Pink", gray: "Gray", off: "Off" }
export const TINT_COLORS: Record<keyof typeof TINTS, string> = {
  purple: "oklch(0.62 0.2 293)",
  blue: "oklch(0.62 0.18 255)",
  green: "oklch(0.64 0.17 149)",
  amber: "oklch(0.72 0.16 75)",
  pink: "oklch(0.65 0.21 355)",
  gray: "oklch(0.6 0 0)",
  off: "transparent",
}
// Seconds. 0 stays until the row is clicked.
export const STAYS = { "4": "4 seconds", "15": "15 seconds", "60": "1 minute", "300": "5 minutes", "0": "Until clicked" }
// Seconds between two looks. 0 looks only when asked.
export const SPEEDS = { "10": "As fast as possible", "60": "Every minute", "300": "Every 5 minutes", "0": "Only by hand" }

const DEFAULTS = {
  theme: "system" as keyof typeof THEMES,
  tint: "purple" as keyof typeof TINTS,
  stay: "4" as keyof typeof STAYS,
  speed: "10" as keyof typeof SPEEDS,
}
export type Settings = typeof DEFAULTS
const KEY = "issues-settings"

function load(): Settings {
  let saved: Partial<Settings> = {}
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? "null") ?? {}
  } catch {}
  // The theme had its own key before there were settings.
  const old = localStorage.getItem("issues-theme")
  if (!saved.theme && (old === "light" || old === "dark")) saved.theme = old
  const all = { ...DEFAULTS, ...saved }
  return {
    theme: all.theme in THEMES ? all.theme : DEFAULTS.theme,
    tint: all.tint in TINTS ? all.tint : DEFAULTS.tint,
    stay: all.stay in STAYS ? all.stay : DEFAULTS.stay,
    speed: all.speed in SPEEDS ? all.speed : DEFAULTS.speed,
  }
}

let settings = load()
const listeners = new Set<() => void>()
const device = matchMedia("(prefers-color-scheme: dark)")

function apply() {
  const root = document.documentElement
  const dark = settings.theme === "system" ? device.matches : settings.theme !== "light"
  const black = settings.theme === "black"
  root.classList.toggle("dark", dark)
  root.classList.toggle("black", black)
  // The title bar of the installed app follows.
  document.querySelector<HTMLMetaElement>("meta[name=theme-color]")!.content = black ? "#000000" : dark ? "#0a0a0a" : "#ffffff"
  root.style.setProperty("--fresh", TINT_COLORS[settings.tint])
  root.style.setProperty("--fresh-for", `${settings.stay}s`)
}
apply()
device.addEventListener("change", apply)

export function setSettings(change: Partial<Settings>) {
  settings = { ...settings, ...change }
  localStorage.setItem(KEY, JSON.stringify(settings))
  apply()
  for (const listener of listeners) listener()
}

export const useSettings = () =>
  useSyncExternalStore(
    (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    () => settings,
  )
