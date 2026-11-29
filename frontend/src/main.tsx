import React, { type ComponentType } from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import App from "./App";
import { LoginPage, RegisterPage } from "./pages/AuthPages";
import CreateTaskCategory from "./pages/Task-management/task-categories/CreateTaskCategory";
import UpdateTaskCategory from "./pages/Task-management/task-categories/UpdateTaskCategory";
import CreateTask from "./pages/Task-management/all-tasks/CreateTask";
import ViewTask from "./pages/Task-management/all-tasks/ViewTask";
import UpdateTask from "./pages/Task-management/all-tasks/UpdateTask";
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
          <Route path="/task-management/task-categories/create" element={<CreateTaskCategory />} />
          <Route path="/task-management/task-categories/:categoryId/edit" element={<UpdateTaskCategory />} />
          <Route path="/task-management/all-tasks/create" element={<CreateTask />} />
          <Route path="/task-management/all-tasks/:taskId" element={<ViewTask />} />
          <Route path="/task-management/all-tasks/:taskId/edit" element={<UpdateTask />} />
          <Route path="/tasks" element={<Navigate to="/task-management/all-tasks" replace />} />
        </Route>
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
