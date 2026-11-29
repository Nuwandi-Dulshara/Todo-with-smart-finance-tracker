# Sidebar and page organization implementation plan

Goal: Implement the supplied navigation specification using the existing React Router, theme, and authenticated pages.

Architecture: A persistent WorkspaceLayout owns authentication and Sidebar. Central navigation metadata drives links and routes. Preserve Dashboard and AllTasks content; reuse AllTasks for existing archived/deleted views. New pages contain only headings.

Constraints: No backend, public website, authentication UI, dependencies, or new page features. Preserve existing working-tree changes. The explicit list has 49 submenus and 50 pages, including Dashboard.

- [x] Add navigation metadata and a route inventory test; verify 12 sections, unique routes, and all page modules.
- [x] Move Dashboard to Dashboard/Dashboard.tsx, create the specified page modules, and register protected nested routes with /tasks compatibility.
- [x] Extract shared sidebar/layout, retaining logos, profile controls and existing page content. Add accordion, active route state, desktop collapse and accessible mobile drawer.
- [x] Run frontend tests, TypeScript build and lint; review responsive navigation, authentication and preservation of existing features.

Verification: frontend build, lint and 11 tests passed. Independent review identified two mobile loading/error navigation issues, corrected by disabling the menu before session verification and keeping page-level loading/error navigation openers. Browser visual verification could not run because the browser access host is unavailable. Login/registration UI and backend files were not changed by this work.
