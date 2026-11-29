import React, { type ComponentType } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import App from "./App";
import { LoginPage, RegisterPage } from "./pages/AuthPages";
import WorkspaceLayout from "./layouts/WorkspaceLayout";
import { navigationPages } from "./navigation";
import "./index.css";

const modules = import.meta.glob<{ default: ComponentType }>("./pages/**/*.tsx", { eager: true });
const pages = navigationPages;

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<App />} />
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<RegisterPage />} />
        <Route element={<WorkspaceLayout />}>
          {pages.map(page => {
            const Page = modules[`./pages/${page.module}.tsx`].default;
            return <Route key={page.route} path={page.route} element={<Page />} />;
          })}
          <Route path="/tasks" element={<Navigate to="/task-management/all-tasks" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
