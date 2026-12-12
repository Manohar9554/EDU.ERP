# EDU.ERP

College ERP academic portal: a React single-page application backed by a PostgreSQL + Express REST API with role-based access control (RBAC), Super Admin provisioning, Head of Department (HOD) workspace, Faculty classroom/lab execution, and Student academic portals.

## Workspaces

| Workspace | Stack | Status |
| --- | --- | --- |
| `frontend/` | React 19, Vite 8, Tailwind CSS v4, React Router 7, Recharts, jsPDF | Working SPA |
| `backend/` | Node.js, Express 4, PostgreSQL (`pg`), JWT, bcryptjs, Multer, RBAC | Working REST API |

## Feature Status

| Area | Status |
| --- | --- |
| Public Landing Page (`/`) & Login (`/login`) | Done — editorial landing page with live workspace preview, role entry flow, and back navigation |
| Authentication (JWT access token + rotating HttpOnly refresh cookie) | Done |
| RBAC: 5 roles, granular permission flags, admin matrix editor | Done |
| Admin Console (`/admin/*`): overview, academics, users, allocations, audit trail | Done |
| HOD Workspace (`/hod/*`): dashboard KPIs, faculty accounts, class assignments, timetable with clash checks & publish workflow, department attendance monitoring & geofence | Done |
| Faculty Portal (`/faculty/*`): period-by-period QR (rotating token + GPS geofence, no IP restriction) & manual attendance, Internal Scores (Theory/Practical rules, CSV import/export, `Save Draft` / `Save & Notify` / `Submit`), Study Materials (`multer` upload, unit folders, update/delete) | Done |
| Student Portal (`/portal`, `/student/*`): Hub, Attendance & QR Check-In, Exam Results & PDF Marksheet, Study Materials (current + previous semesters for backlog revision), Notification Center (Marks single-subject popup, Absent/`< 75%` attendance alerts, Materials redirect) | Done |
| Principal Portal | Placeholder (`/portal`, permissions defined in RBAC matrix) |

## Tech Stack

- **Frontend:** React 19, Vite 8, Tailwind CSS v4, React Router 7, Recharts, jsPDF, `qrcode`
- **Backend:** Express 4, PostgreSQL (via `pg`), `bcryptjs`, `jsonwebtoken`, `multer`
- **Security:** in-memory access tokens, HttpOnly refresh cookies with rotation, permission middleware, audit logs inside transactions, login rate limiting

## Repository Structure

```text
EDU.ERP/
├── frontend/
│   ├── .env.example                     # VITE_API_URL template
│   ├── index.html
│   ├── vite.config.js
│   └── src/
│       ├── main.jsx                     # BrowserRouter + AuthProvider
│       ├── App.jsx                      # Public + protected role-based route tree
│       ├── components/                  # ProtectedRoute
│       ├── context/                     # AuthContext + role helpers
│       ├── data/                        # Student profile display fallback
│       ├── lib/
│       │   ├── api.js                   # Fetch wrapper, token refresh, session expiry
│       │   ├── hodApi.js                # HOD workspace API client
│       │   ├── facultyApi.js            # Faculty attendance, scores, materials API client
│       │   └── studentApi.js            # Student overview, attendance, results, materials, notifications
│       ├── models/
│       │   ├── Attendance/              # Attendance dashboard + QR Check-In modal
│       │   ├── ExamResult/              # Exam results dashboard + PDF marksheet
│       │   ├── Materials/               # Student study materials + backlog revision browser
│       │   └── Notifications/           # Slide-over Notification Drawer + single-subject popup
│       ├── pages/
│       │   ├── LandingPage.jsx          # Public marketing & portal preview page
│       │   ├── LoginPage.jsx            # Theme-matched login screen
│       │   ├── RolePortalLanding.jsx    # Fallback role overview (Principal)
│       │   ├── HomeHub.jsx              # Student hub snapshot cards
│       │   ├── admin/                   # Admin overview, academics, users/RBAC, allocations
│       │   ├── hod/                     # HOD dashboard, faculty, assignments, timetable, attendance
│       │   ├── faculty/                 # Faculty QR/manual attendance, scores, materials
│       │   └── student/                 # Student 248px sidebar + bottom bar shell
│       ├── shared/                      # Icons, theme, CustomSelect, SegmentedControl, live QR card
│       └── modules/registry.js          # Student model registry
├── backend/
│   ├── config/                          # DB pool + runtime env validation
│   ├── controllers/                     # Auth, Admin, HOD, Faculty, Student, Materials, Notifications
│   ├── db/
│   │   ├── migrations/                  # 001–010 SQL migrations
│   │   └── seeds/                       # Roles, permissions, demo academic structure & users
│   ├── middleware/                      # Auth, RBAC, uploadMaterial, errors, rate limit, headers
│   ├── routes/                          # auth, admin, hod, faculty, student
│   ├── services/                        # Business logic + GPS/QR + notifications + audit trail
│   ├── tests/                           # Node test runner unit tests (34 tests across 8 suites)
│   ├── uploads/                         # Uploaded study materials (stored outside git)
│   ├── .env.example
│   └── server.js
├── .gitignore
└── README.md
```

## Getting Started

### 1. Backend

Prerequisites: Node.js 18+ and PostgreSQL 15+ running natively. This project is configured for native PostgreSQL on port `5434`; Docker is optional.

```bash
cd backend
cp .env.example .env
# Set DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5434/edu_erp,
# PORT, CLIENT_URL, JWT_SECRET, JWT_REFRESH_SECRET, and SEED_* passwords in .env
npm install
psql -h localhost -p 5434 -U postgres -c "CREATE DATABASE edu_erp;"
npm run migrate
npm run seed
npm run dev               # uses PORT from .env (5000 in .env.example)
```

If `psql` is not on `PATH`, use your PostgreSQL install's `bin` directory (for example `C:\Program Files\PostgreSQL\19\bin\psql.exe`). The API has no hardcoded port, database, or password fallbacks.

Health check: `GET http://localhost:5000/api/health`

The API validates required environment variables on startup. In production it refuses weak or placeholder JWT secrets.

### 2. Frontend

```bash
cd frontend
cp .env.example .env      # required; set VITE_API_URL to the backend URL
npm install
npm run dev               # http://localhost:5173
```

The backend `CLIENT_URL` must match the frontend origin for credentialed CORS requests.

## Default Seed Accounts

| Role | Name | Email | Password (`backend/.env` example) |
| --- | --- | --- | --- |
| Super Admin | System Super Admin | `admin@mpics.edu.in` | `SEED_ADMIN_PASSWORD` (`Admin@123`) |
| HOD | Savan K Patel (`SKP`) | `skp@mpics.edu.in` | `SEED_HOD_PASSWORD` (`Hod@1234`) |
| Faculty | Neha B Patel (`NBP`) | `nbp@mpics.edu.in` | `SEED_FACULTY_PASSWORD` (`Faculty@123`) |
| Student | Student Name (`25032211001`) | `student@mpics.edu.in` | `SEED_STUDENT_PASSWORD` (`Student@123`) |

Re-running `npm run seed` restores these demo passwords and the baseline RBAC matrix. The seed reads all passwords and the database connection from `.env` with no hardcoded password fallbacks, and refuses to run when `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true` is set.

## Scripts

### Frontend (`frontend/`)

- `npm run dev` — start the Vite dev server
- `npm run build` — production build in `dist/`
- `npm run preview` — preview the production build
- `npm run lint` — run ESLint

### Backend (`backend/`)

- `npm run dev` — start with nodemon on the port from `backend/.env`
- `npm start` — start the API
- `npm run migrate` — apply SQL migrations (`001`–`010`)
- `npm run seed` — seed roles, permissions, and demo data
- `npm test` — run all 34 unit tests across 8 suites with the Node test runner

## Security Model

- **Access token:** short-lived JWT (default 15 min), kept in memory only — never `localStorage`.
- **Refresh token:** `HttpOnly` cookie scoped to `/api/auth`, rotated on every refresh and revoked on logout.
- **RBAC:** every protected route enforces both role membership (`requireRole`) and explicit permission flags (`requirePermission`). `SUPER_ADMIN` cannot mark attendance or modify marks.
- **Audit trail:** every create/update/delete, score notification, material upload, attendance session action, and auth event writes to `audit_logs` inside the database transaction.
- **QR Attendance checks:** uses rotating HMAC tokens and Haversine GPS latitude/longitude geofencing (no IP restriction, works over mobile data).
- **Rate limiting & headers:** login rate-limiting per IP/account plus security headers (`X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`, and HSTS in production).
- **Session expiry:** if token refresh fails with `401`/`403`, the frontend clears auth state and redirects to `/login`.

Never commit `backend/.env` or `frontend/.env`. Both are git-ignored; use `.env.example`.

## Adding a Frontend Student Model

1. Create `frontend/src/models/<ModelName>/`.
2. Register it in `frontend/src/modules/registry.js` with `status: 'ready'` and a lazy-loaded component.
3. `StudentPortalShell` and `HomeHub` render the model automatically.

## Production Checklist

- Set `NODE_ENV=production`, strong `JWT_SECRET` / `JWT_REFRESH_SECRET`, and the production `DATABASE_URL`.
- Put the API behind HTTPS so `Secure` refresh cookies work.
- Set `TRUST_PROXY` to the number of reverse proxies so rate limiting sees client IPs.
- Configure the web server to rewrite SPA routes to `frontend/dist/index.html`.
- Back up `backend/uploads/` alongside PostgreSQL so uploaded study materials persist across deploys.
- Run `npm run migrate` and `npm test` in CI before deploying.
