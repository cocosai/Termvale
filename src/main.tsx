import React from "react";
import ReactDOM from "react-dom/client";
import App from "./App";
import { ContextMenuProvider } from "./components/common/ContextMenu";
import { applySettingsToDom, useAppStore } from "./store/useAppStore";
import "./styles/fonts.css";
import "./styles/global.css";

// Synchronize saved theme polarity, accent color, and locale before React's first paint.
applySettingsToDom(useAppStore.getState().settings);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <ContextMenuProvider>
      <App />
    </ContextMenuProvider>
  </React.StrictMode>,
);
