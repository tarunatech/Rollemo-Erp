# Rollamo Engineering ERP — Frontend

Modular React 19 + TypeScript + Vite 8 frontend for Rollamo Die & Tool Pvt. Ltd., optimized for low-bandwidth (~4 Mbps) plant connectivity.

## Prerequisites

- Node.js 18+
- Running Rollamo ERP backend API (`/api/v1`)

## Setup

1. Copy environment template:
   ```bash
   cp .env.example .env
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start development server:
   ```bash
   npm run dev
   ```

## Scripts

- `npm run dev` — Start Vite dev server
- `npm run build` — Type-check (`tsc -b`) and build production bundle (`dist/`)
- `npm run lint` — Run ESLint across `src/`
- `npm run preview` — Preview production build locally

## Architecture Conventions

- **Modules**: Add new ERP domains under `src/modules/<module-name>/` (`pages/`, `components/`, `hooks/`, `services/`, `types/`, `index.ts`).
- **Routing**: Register lazy-loaded routes in `src/app/router/lazyPages.ts`, `routes.ts`, and `index.tsx`.
- **Navigation**: Register sidebar entries in `src/app/config/navigation.ts`.
- **API & Caching**: Use `apiClient` (`src/services/api/apiClient.ts`) and TanStack React Query with `CACHE_POLICIES` (`src/constants/queryKeys.ts`).
