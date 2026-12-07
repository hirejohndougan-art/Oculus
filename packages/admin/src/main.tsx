import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { watchErrors } from "./assistant/reportErrors";
import { registerServiceWorker } from "./serviceWorker";
import "./styles/tokens.css";
import "./styles/fonts.css";
import "./styles/global.css";

// The admin's own errors go to the Problems list, with no private data (T-107d).
watchErrors();
// Installable as an app on a phone or computer (T-145a, D-300).
registerServiceWorker();

const root = document.getElementById("root");
if (root === null) throw new Error("the page has no #root");
createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
