import "./styles.css";
import { i18n } from "@lingui/core";
import { I18nProvider } from "@lingui/react";
import { loadText } from "@soundfold/text";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./app.tsx";
import { startApp } from "./start-up.ts";

const root = document.getElementById("root");
if (!root) throw new Error("index.html has no #root.");

loadText();
void startApp();
createRoot(root).render(
  <StrictMode>
    <I18nProvider i18n={i18n}>
      <App />
    </I18nProvider>
  </StrictMode>,
);
