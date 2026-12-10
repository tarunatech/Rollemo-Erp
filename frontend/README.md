# Rollamo Engineering ERP — Frontend

Modular React 19 + TypeScript + Vite 8 frontend for Rollamo Engineering, tuned for low-bandwidth (~4 Mbps) plant connectivity.

## Prerequisites

- Node.js 22+
- Running Rollamo ERP backend API (`/api/v1`)

## Setup

```bash
cp .env.example .env
npm install
npm run dev
```

### Environment Variables

| Variable | Purpose | Example |
|---|---|---|
| `VITE_API_BASE_URL` | Backend REST API v1 base URL | `http://localhost:5000/api/v1` |
| `VITE_APP_NAME` | Application display name | `Rollamo Engineering ERP` |
| `VITE_DEFAULT_PLANT` | Initial UI plant filter context (display only; never an auth scope) | `SAVLI-P1` |

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run build` — Type-check (`tsc -b`) and build production bundle (`dist/`)
- `npm run typecheck` — Run TypeScript type check (`tsc -b`)
- `npm run lint` — Run ESLint across `src/`
- `npm test` — Run Vitest unit tests (`src/tests/**/*.test.{ts,tsx}`)
- `npm run preview` — Preview production build locally

## Architecture Conventions

- **Modules**: Place each ERP domain under `src/modules/<module-name>/` (`pages/`, `components/`, `hooks/`, `services/`, `types/`, `index.ts`).
- **API & Server State**: Keep Axios calls inside `services/` using `apiClient` (`src/services/api/apiClient.ts`) and wrap them with TanStack Query hooks + `createModuleQueryKeys` (`src/constants/queryKeys.ts`). Never call Axios directly from JSX components and never duplicate server responses in Zustand.
- **Client UI State**: Keep `src/store/ui.store.ts` strictly for shared UI state (sidebar collapse, active plant filter context, currency).
- **Local & URL State**: Use React `useState`/`useReducer` for modal/form/local UI state and `useSearchParams` for shareable filters, search terms, and pagination.
- **Routing**: Register lazy-loaded routes in `src/app/router/lazyPages.ts`, `routes.ts`, and `index.tsx`.
- **Navigation**: Register sidebar entries in `src/app/config/navigation.ts`.
