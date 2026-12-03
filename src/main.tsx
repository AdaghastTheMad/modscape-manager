import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "./theme/base.css";
import "./theme/components.css";
import "./theme/app.css";
import App from "./App";
import { getPrefs } from "./prefs";
import { applyZoom } from "./zoom";

void applyZoom(getPrefs().uiZoom);
// Linux (WebKitGTK): scrollbars that take their own space (theme/app.css), so they never cover buttons.
if (/Linux/.test(navigator.userAgent) && !/Android/.test(navigator.userAgent)) document.documentElement.classList.add("os-linux");

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
