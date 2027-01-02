import { createRoot } from "react-dom/client"
import App from "./App"
import { say } from "./lib/actions"
import { countLinks } from "./lib/count"
import { startApp } from "./lib/install"
import { arrive } from "./lib/login"
import "./index.css"

startApp()
countLinks()

arrive().then((trouble) => {
  createRoot(document.getElementById("root")!).render(<App />)
  if (trouble) say(trouble, { bad: true })
})
