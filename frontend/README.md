# Organix AI — Frontend

React 19 + TypeScript + Vite single-page application for Organix AI.

## Local Development

1. Copy `.env.example` to `.env` (defaults to `VITE_API_BASE_URL=/api/v1`).
2. Install dependencies and start the Vite dev server (proxies `/api` to `http://127.0.0.1:8000`):

```powershell
npm install
npm run dev
```

Keep browser requests on a consistent host (`localhost` vs `127.0.0.1`) so `SameSite=Lax` HttpOnly session cookies are sent on API requests.

## Scripts & Verification

- `npm run dev` — Start development server with HMR.
- `npm run build` — Type-check (`tsc -b`) and build production bundle.
- `npm run lint` — Run ESLint across all TypeScript and React files.
- `npm test` — Run the Node.js unit and route/validation test suite (`tests/*.test.mjs`).
