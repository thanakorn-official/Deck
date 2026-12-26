import "@noah/ui/ui.css";
import "./styles.css";
import "./tiles.css";
import { createRoot } from "react-dom/client";
import { Phone } from "./Phone";

createRoot(document.getElementById("root") as HTMLElement).render(<Phone />);
