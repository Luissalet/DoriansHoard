import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource-variable/manrope";
import App from "./App";
import "./style.css";
import "./reflection.css";
import { installCopilot } from "./copilot-context";
installCopilot();
const uriLinksScript = "/api/family/uri-links.js";
void import(/* @vite-ignore */ uriLinksScript);
ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
