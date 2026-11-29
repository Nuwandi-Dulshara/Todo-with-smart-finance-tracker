# Task Category Management implementation plan

Goal: Implement user-owned task category CRUD with persisted data and existing application styling.
Architecture: FastAPI category endpoints, SQLAlchemy category records and task association, Alembic backfill of real existing categories. React list/create/update pages inside the existing protected layout with shared form and API helper. Retain existing task string APIs and task picker choices for compatibility.
Scope: Only category management and required task-category/routing integration. No dummy data, dependencies or unrelated redesign.

## Backend (delegated independently under dispatching-parallel-agents)
- [ ] Write failing tests for CRUD, required/duplicate names, ownership, filters/pagination, rename consistency and used-category delete protection.
- [ ] Implement model, schemas, API, migration and task write association. GET /task-categories returns items,total,page,pageSize; /options returns id,name choices; POST/PUT accept name,description. DELETE returns JSON. Names max60, descriptions max2000. Unique trimmed case-insensitive name per user. Date filters are inclusive UTC dates.
- [ ] Test migration and backend regression suite.

## Frontend
- [ ] Implement shared category API/types and validation helpers, with validation tests.
- [ ] Implement TaskCategories.tsx table/search/date range/pagination/delete, CreateTaskCategory.tsx and UpdateTaskCategory.tsx with shared form and server-error handling. SweetAlert2 confirmation matches supplied text exactly.
- [ ] Register create/edit protected routes, retain parent sidebar highlighting, integrate actual category options into existing task selectors without redesign.
- [ ] Verify build/lint/frontend tests and backend tests; review and resolve defects. Apply migration if local database is available and report any deployment requirement honestly.

Review focus: Cross-account IDs, case/whitespace duplicates, concurrent task assignment vs category deletion, pending requests during navigation, edit failure preserving inputs, invalid date range, last-page deletion, session expiry.
