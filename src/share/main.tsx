import React from "react";
import ReactDOM from "react-dom/client";
import { ShareViewerApp } from "./ShareViewerApp";
import "../index.css";

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <ShareViewerApp />
  </React.StrictMode>
);
