# Rollamo-Eng

Full-stack application with a React frontend and Express/TypeScript backend.

## Project Structure

```text
├── frontend/
│   ├── public/
│   ├── src/
│   │   ├── assets/
│   │   ├── components/
│   │   ├── layouts/
│   │   ├── modules/
│   │   ├── hooks/
│   │   ├── services/
│   │   ├── store/
│   │   ├── types/
│   │   ├── utils/
│   │   ├── App.tsx
│   │   ├── main.tsx
│   │   └── index.css
│   └── package.json
│
├── backend/
│   ├── src/
│   │   ├── config/
│   │   ├── database/
│   │   │   ├── schema/
│   │   │   ├── migrations/
│   │   │   └── seed/
│   │   ├── modules/
│   │   ├── middleware/
│   │   ├── services/
│   │   ├── sockets/
│   │   ├── types/
│   │   ├── utils/
│   │   ├── app.ts
│   │   └── server.ts
│   │
│   ├── .env
│   ├── .env.example
│   ├── drizzle.config.ts
│   ├── tsconfig.json
│   └── package.json
│
└── README.md
```

## Getting Started

### Prerequisites

- Node.js (v18+)
- npm / pnpm / yarn
- PostgreSQL

### Backend Setup

1. Navigate to the backend directory:
   ```bash
   cd backend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Configure environment variables:
   ```bash
   cp .env.example .env
   ```
4. Run migrations:
   ```bash
   npm run db:migrate
   ```
5. Start development server:
   ```bash
   npm run dev
   ```

### Frontend Setup

1. Navigate to the frontend directory:
   ```bash
   cd frontend
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Start development server:
   ```bash
   npm run dev
   ```

