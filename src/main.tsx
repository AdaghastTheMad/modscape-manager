import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme/base.css";
import "./theme/components.css";
import "./theme/app.css";
import App from "./App";
import { getPrefs } from "./prefs";
import { applyZoom } from "./zoom";

void applyZoom(getPrefs().uiZoom);

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
