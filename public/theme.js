// Runs before the first paint, so a dark page never flashes white. src/lib/settings.ts takes over from here.
try {
  const theme = JSON.parse(localStorage.getItem("issues-settings") ?? "{}").theme ?? localStorage.getItem("issues-theme") ?? "system"
  if (theme === "system" ? matchMedia("(prefers-color-scheme: dark)").matches : theme !== "light") {
    document.documentElement.classList.add("dark")
    if (theme === "black") document.documentElement.classList.add("black")
    document.querySelector("meta[name=theme-color]").content = theme === "black" ? "#000000" : "#0a0a0a"
  }
} catch {}
