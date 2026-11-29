# All Tasks backend implementation plan

User requests connecting the supplied AllTasks.tsx/CSS to the real backend. Existing authorization delegates technical choices, requires user isolation, empty new accounts, preserving designs and working features. Implement inline in the supplied workspace.

1. Add failing API tests for shared dashboard/task records, rich fields, ownership, soft deletion/restoration, atomic bulk updates, derived expenses and persistent server timers.
2. Extend dashboard_tasks with status, bucket, validated JSON detail fields, updated timestamp and server timer fields. Migrate existing tasks without loss. Add authenticated /api/v1/tasks endpoints and keep dashboard completion/status consistent.
3. Replace local demo state and mutations with server-confirmed requests; use UUID task IDs, signed-in profile, loading/retry/errors and duplicate-submission guards. Preserve filters, views, pagination, drawers, confirmations, styling and all existing controls.
4. Apply migration, run backend/client tests, frontend build/lint, and live PostgreSQL checks. Request independent code review and fix substantive findings.

Design decisions: shared task table; recoverable bucket-based archive/delete; server-authoritative timer with at most one running task per user; expense totals derived from real linked transactions; metadata fields persist without inventing scheduled notifications or file-upload functionality that the supplied page does not implement. CSS is unchanged. Dependencies must belong to the same account and cannot form a cycle.
