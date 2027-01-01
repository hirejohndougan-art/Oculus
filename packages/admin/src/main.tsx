import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { loadAdminEnglish } from "./i18n";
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
// The admin's English words are a chunk of their own (D-450): wait for them,
// then draw the first screen. If the chunk can't be fetched, the screens show
// their keys' fallbacks as before rather than nothing at all.
void loadAdminEnglish()
  .catch(() => undefined)
  .then(() => {
    createRoot(root).render(
      <StrictMode>
        <App />
      </StrictMode>,
    );
    // No first screen has a file to choose, so its look comes after it (S-3690).
    import("./styles/later.css").catch(() => undefined);
  });
