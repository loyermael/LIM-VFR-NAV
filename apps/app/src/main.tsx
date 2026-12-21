import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { InstallGate } from "./InstallScreen";
import { detectLang } from "./i18n";
import { watchInstall } from "./install";
import "./styles.css";

watchInstall();

const root = document.getElementById("root");
if (!root) throw new Error("#root introuvable");
createRoot(root).render(
  <StrictMode>
    <InstallGate lang={detectLang()}>
      <App />
    </InstallGate>
  </StrictMode>,
);
