# EDU.ERP

College ERP for MPICS College: a React single-page app backed by a PostgreSQL + Express API with role-based access control (RBAC), user provisioning, academic structure management, and class allocations.

## Workspaces

| Workspace | Stack | Status |
| --- | --- | --- |
| `frontend/` | React 19, Vite, Tailwind CSS v4, React Router, Recharts, jsPDF | Working SPA |
| `backend/` | Node.js, Express, PostgreSQL, JWT, RBAC | Working REST API |

## Feature Status

| Area | Status |
| --- | --- |
| Authentication (JWT access token + rotating HttpOnly refresh cookie) | Done |
| RBAC: 5 roles, ~40 permissions, admin matrix editor | Done |
| Admin overview, academics, users, allocations, audit trail | Done |
| Student portal: hub, attendance, exam results, PDF exports | Done (attendance/results API-backed) |
| HOD portal | In progress: Dashboard + Faculty Accounts done; other modules being added from the reference guide |
| Principal / Faculty portals | Placeholder (permissions listed only) |
| Faculty attendance marking, scores entry, study materials, notices APIs | Not implemented yet |

## Tech Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS v4, React Router 7, Recharts, jsPDF
- **Backend:** Express 4, PostgreSQL (via `pg`), `bcryptjs`, `jsonwebtoken`
- **Security:** in-memory access tokens, HttpOnly refresh cookies with rotation, permission middleware, audit logs, login rate limiting

## Repository Structure

```text
EDU.ERP/
├── frontend/
│   ├── .env.example                 # VITE_API_URL template
│   ├── index.html
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx                 # BrowserRouter + AuthProvider
│       ├── App.jsx                  # Role-based route tree
│       ├── components/              # ProtectedRoute
│       ├── context/                 # AuthContext + role helpers
│       ├── data/                    # Fallback student profile for portal chrome
│       ├── lib/api.js               # Fetch wrapper, token refresh, session expiry
│       ├── lib/studentApi.js        # Student profile, overview, attendance, results
│       ├── models/
│       │   ├── Attendance/          # API-backed attendance dashboard
│       │   └── ExamResult/          # API-backed results + PDF marksheet
│       ├── pages/
│       │   ├── LoginPage.jsx
│       │   ├── RolePortalLanding.jsx
│       │   ├── HomeHub.jsx
│       │   ├── hod/                   # HOD dashboard and module shells
│       │   ├── admin/               # Admin console pages
│       │   └── student/             # Student portal shell
│       ├── shared/                  # Icons, theme, select, error boundary
│       └── modules/registry.js      # Student model registry
├── backend/
│   ├── config/                      # DB pool + runtime env validation
│   ├── controllers/
│   ├── db/
│   │   ├── migrations/              # 001 RBAC/auth, 002 academic structure, 003 attendance/results, 004 HOD
│   │   └── seeds/                   # Baseline roles, permissions, demo data
│   ├── middleware/                  # Auth, RBAC, errors, rate limit, headers
│   ├── routes/
│   ├── services/
│   ├── tests/                       # Node test runner unit tests
│   ├── utils/                       # Audit + validation helpers
│   ├── .env.example
│   └── server.js
├── .gitignore
└── README.md
```

## Getting Started

### 1. Backend

Prerequisites: Node.js 18+ and PostgreSQL 15+ running natively. This project is configured for the native server on port `5434`; Docker is optional.

```bash
cd backend
cp .env.example .env
# Set DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5434/edu_erp,
# PORT, CLIENT_URL, JWT_SECRET, JWT_REFRESH_SECRET, and the SEED_* passwords in .env
npm install
psql -h localhost -p 5434 -U postgres -c "CREATE DATABASE edu_erp;"
npm run migrate
npm run seed
npm run dev               # uses PORT from .env (5000 in .env.example)
```

If `psql` is not on `PATH`, use your PostgreSQL install's `bin` directory (for example `C:\Program Files\PostgreSQL\19\bin\psql.exe`). The API has no hardcoded port, database, or password fallbacks.

Health check: `GET http://localhost:5000/api/health`

The API validates required environment variables on startup. In production it refuses weak/default JWT secrets.

### 2. Frontend

```bash
cd frontend
cp .env.example .env      # required; set VITE_API_URL to the backend URL
npm install
npm run dev               # http://localhost:5173
```

The backend `CLIENT_URL` must match the frontend origin for credentialed CORS requests.

## Default Seed Accounts

| Role | Email | Password |
| --- | --- | --- |
| Super Admin | `admin@mpics.edu.in` | `SEED_ADMIN_PASSWORD` from `.env` (example: `Admin@123`) |
| HOD | `skp@mpics.edu.in` | `SEED_HOD_PASSWORD` from `.env` (example: `Hod@1234`) |
| Student | `student@mpics.edu.in` | `SEED_STUDENT_PASSWORD` from `.env` (example: `Student@123`) |

Re-running `npm run seed` restores these demo passwords and the baseline RBAC matrix. The seed reads all three passwords and the database connection from `.env`; there are no hardcoded password fallbacks. The seed refuses to run with `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true` is set.

## Scripts

### Frontend (`frontend/`)

- `npm run dev` — start the Vite dev server
- `npm run build` — production build in `dist/`
- `npm run preview` — preview the production build
- `npm run lint` — run ESLint

### Backend (`backend/`)

- `npm run dev` — start with nodemon on the port from `backend/.env`
- `npm start` — start the API
- `npm run migrate` — apply SQL migrations
- `npm run seed` — seed roles, permissions, and demo data
- `npm test` — run unit tests with the Node test runner

## Security Model

- **Access token:** short-lived JWT (default 15 min), kept in memory only — never `localStorage`.
- **Refresh token:** `HttpOnly` cookie scoped to `/api/auth`, rotated on every refresh and revoked on logout.
- **RBAC:** every admin route requires an explicit permission flag; every student data route requires both an authenticated student and the matching `*:read_own` permission.
- **Audit trail:** every create/update/delete and auth event is written to `audit_logs` inside the same transaction.
- **Rate limiting:** login attempts are limited per IP and per account (in-memory, configurable via `LOGIN_RATE_LIMIT_*`).
- **Headers:** `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and HSTS in production.
- **Session expiry:** if token refresh fails with 401/403, the frontend clears stale auth state and redirects to login.

Never commit `backend/.env` or `frontend/.env`. Both are ignored; use the provided `.env.example` files.

## Adding a Frontend Model

1. Create `frontend/src/models/<ModelName>/`.
2. Register it in `frontend/src/modules/registry.js` with `status: 'ready'` and a lazy-loaded component.
3. The student hub and sidebar render the model automatically.

## Production Checklist

- Set `NODE_ENV=production`, strong `JWT_SECRET` / `JWT_REFRESH_SECRET`, and the real `DATABASE_URL`.
- Put the API behind HTTPS; refresh cookies become `Secure` in production.
- Set `TRUST_PROXY` to the number of reverse proxies so rate limiting sees client IPs.
- Configure the web server to rewrite SPA routes to `frontend/dist/index.html`.
- Add a shared rate limit at the proxy/gateway if running multiple API instances.
- Run `npm run migrate` and `npm test` in CI before deploying.
