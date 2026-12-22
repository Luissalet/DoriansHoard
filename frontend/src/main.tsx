import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import "./hoard-theme.css";
import "./app.css";
import { installCopilot } from "./copilot-context";
import { startTheme } from "./theme";
startTheme();
installCopilot();
const uriLinksScript = "/api/family/uri-links.js";
void import(/* @vite-ignore */ uriLinksScript);
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
