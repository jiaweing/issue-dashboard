import { createRoot } from "react-dom/client"
import App from "./App"
import { startApp } from "./lib/install"
import "./index.css"

startApp()

createRoot(document.getElementById("root")!).render(<App />)