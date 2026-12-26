import "@noah/ui/ui.css";
import "../phone/tiles.css";
import "./styles.css";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { TrayCard } from "./TrayCard";

createRoot(document.getElementById("root") as HTMLElement).render(getCurrentWindow().label === "card" ? <TrayCard /> : <App />);
