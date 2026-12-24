# EDU.ERP

College ERP academic portal built with React 19, Vite, Express, and PostgreSQL. Features role-based access control (RBAC), Super Admin provisioning, Head of Department (HOD) workspace, Faculty classroom/lab execution (QR + GPS attendance, Internal Scores, Study Materials), and a Student Portal (Attendance + QR check-in, Exam Results + PDF marksheets, Materials + backlog revision, and Notifications).

## Workspaces

| Workspace | Stack | Status |
| --- | --- | --- |
| `frontend/` | React 19, Vite 8, Tailwind CSS v4, React Router 7, Recharts, jsPDF, `qrcode`, `jsqr` | Working SPA |
| `backend/` | Node.js, Express 4, PostgreSQL (`pg`), JWT, `bcryptjs`, Multer, RBAC | Working REST API |

## Feature Status

| Area | Status | Details |
| --- | --- | --- |
| Sign In (`/`) & Forgot Password (`/forgot-password`) | Done | Direct sign-in at `/` (`/login` redirects to `/`), institutional email **or** student enrollment number login, password visibility toggle, and static Forgot Password help placeholder (email reset deferred) |
| Authentication & Security | Done | In-memory JWT access tokens, rotating `HttpOnly` refresh cookies, per-IP & per-account rate limiting, security headers, transactional `audit_logs`, self-service **Change password** across all 4 portals |
| RBAC & Admin Console (`/admin/*`) | Done | 5 roles (`SUPER_ADMIN` labeled **Admin**, `PRINCIPAL`, `HOD`, `FACULTY`, `STUDENT`), granular permission flags, Active Academic Term switcher (Odd/Even term enforcement), Admin RBAC matrix editor, bulk CSV student onboarding (dry-run preview + optional shared initial password), select-all & transactional bulk user delete, enrollment/promotion history, subject exam-pattern & `admission_batch` management (`theory-50` / `theory-100` / `practical`, `L+P` credits/hours, `MAJOR`–`VAC`), academics, users, allocations, audit logs |
| HOD Workspace (`/hod/*`) | Done | Clickable Department KPIs, amber/crimson attention carousel, **Subjects & Live Allocations** (`/hod/subjects`: live faculty per subject, filterable by term/sem/status with mobile cards), faculty accounts & per-term workload caps, batch-aware cascading class assignments, draft/publish weekly timetable with clash checks, department attendance & `< 75%` defaulters monitor, campus GPS geofence, **Marks Verification** (`/hod/scores`: live amber sidebar badge, inbox-style `status=ACTION` default hiding approved sheets, server-side `termId`/`semester`/`divisionId`/`q`/`limit`/`offset` pagination, collapsed **Approved archive** accordions, return with feedback, or approve & notify students), HOD study-materials oversight |
| Faculty Portal (`/faculty/*`) | Done | Live period-by-period QR attendance (rotating HMAC tokens + GPS geofence, no IP restriction, `2s` live roster updates, locked QR-verified `Present` scans, **Close QR** danger action), dedicated **Recent Sessions** sidebar page (`/faculty/sessions`), Manual roll call, Scheme-derived Internal Scores (`theory-50` CE 25, `theory-100` CE 50, `practical` CE 50 profiles, unified component marks, `Pending` vs `0` & `Partial`/`Complete` gating, per-component editor audit trail, sticky student column shadow, sticky bottom **Save Draft / Submit** bar, **Marking queue** slide-up flow, **Re-edit** search by last 3 digits/roll/name, CSV import/export), Assignment-scoped Study Materials (`multer` upload, unit folders, edit/delete), self-service **Change password** |
| Student Portal (`/student/*`) | Done | **Dashboard** snapshot cards (`StudentDashboard.jsx`, real path routing), batch-aware subject filtering, Attendance (live DB sync from `attendance_records` with no HOD gate, Month/Week/Day views, 75% target guidance, camera QR scanner + GPS check-in with persistent confirmation), Exam Results (**Internal Assessment** for IA-1/IA-2 + **Other Assessment** compact marksheet tables with smooth expandable detail drawers, plus University Examination SGPA/CGPA, comparison, PDF marksheet & print), Study Materials (current + previous semesters for backlog preparation), Notification Center (Marks single-subject breakdown popup, Absent/`< 75%` alerts, direct Materials redirect), self-service **Change password** |
| Principal Portal | Placeholder | Defined in RBAC matrix (`analytics:principal:read`, `approval:hod_requests`); renders `/portal` summary |

## How the System Works

### 1. System Architecture

```mermaid
flowchart LR
  subgraph Clients["Client Devices"]
    Desktop["Laptop Browser (Admin / HOD / Faculty / Student)"]
    Mobile["Mobile Browser (HTTPS Camera + GPS QR Scan)"]
  end

  subgraph Frontend["Frontend (React 19 + Vite 8)"]
    SPA["Role-Based SPA (/admin, /hod, /faculty, /student)"]
    Proxy["Same-Origin /api Proxy"]
  end

  subgraph Backend["Backend (Node.js + Express 4)"]
    Auth["Auth + Rate Limiter (JWT Memory + HttpOnly Refresh Cookie)"]
    RBAC["requireRole + requirePermission Middleware"]
    Services["Services (Admin, HOD, Attendance QR/GPS, Scores, Materials, Notifications)"]
  end

  subgraph Storage["Persistence"]
    PG["PostgreSQL (Migrations 001-025 + audit_logs)"]
    Disk["Local File Storage (backend/uploads)"]
  end

  Desktop --> SPA
  Mobile --> SPA
  SPA --> Proxy
  Proxy --> Auth
  Auth --> RBAC
  RBAC --> Services
  Services --> PG
  Services --> Disk
```

### 2. End-to-End College Workflow

```mermaid
flowchart TD
  Admin["Super Admin (/admin)"] -->|"Provisions Departments, Academic Terms, Scheme-Based Subjects, Divisions, Users & RBAC"| HOD["HOD (/hod)"]
  HOD -->|"Manages Faculty Accounts, Term Workload Caps & Batch-Scoped Allocations"| Timetable["Weekly Timetable (Clash Check + Publish)"]
  HOD -->|"Configures Campus GPS Coordinates & Radius"| Geo["Department Geofence"]

  Timetable -->|"Scheduled Periods"| Faculty["Faculty (/faculty)"]
  Geo -->|"GPS Bounds"| Faculty

  Faculty -->|"Launches Live QR or Manual Session"| AttFlow["Attendance Sessions & Scans"]
  Faculty -->|"Enters Component Marks via Queue / Re-edit Search"| ScoreFlow["Internal Scores (Scheme CE Profiles + Audit)"]
  Faculty -->|"Uploads Notes by Assigned Subject & Unit Folder"| MatFlow["Study Materials (Assignment-Scoped multer)"]

  AttFlow -->|"QR Verified -> Present Locked; Manual A -> Alert"| Student["Student (/student)"]
  ScoreFlow -->|"Submit for Verification"| HodVerify["HOD Marks Verification (/hod/scores)"]
  HodVerify -->|"Approve & Notify Students"| Student
  HodVerify -.->|"Return with Feedback"| ScoreFlow
  MatFlow -->|"Upload -> Direct Redirect Notification + Backlog Revision"| Student
```

### 3. Live QR + GPS Attendance & Notification Flow

```mermaid
sequenceDiagram
  autonumber
  actor Faculty as "Faculty (Laptop)"
  participant API as "Express API + PostgreSQL"
  actor Student as "Student (Mobile Phone)"

  Faculty->>API: "Start QR Session (Timetable Period + GPS Lat/Lng + Radius)"
  API-->>Faculty: "Active Session + 15s Rotating HMAC Token (EDUQR1...)"

  Student->>Student: "Open Attendance -> Scan QR (Camera + Mobile GPS + Device ID)"
  Student->>API: "POST /api/student/attendance/qr-scan"
  API->>API: "Verify Token Window, Haversine GPS Radius & Single-Device Hash"
  API-->>Student: "Confirmation Modal: Your attendance is done (Present)"
  API-->>Faculty: "2s Live Poll -> Row Locked as Present · QR & Session Count Synced"

  Note over Faculty,Student: "Marks & Materials Notifications"
  Faculty->>API: "Save Draft (silent) -> Submit for Verification"
  API-->>Student: "HOD Approves -> MARKS Notification Opens 1-Subject Breakdown Popup"
  Faculty->>API: "Upload Study Material / Save Manual Absent (A)"
  API-->>Student: "MATERIAL Redirects to Materials | ATTENDANCE Alerts on Absent or < 75%"
```

## Tech Stack

- **Frontend:** React 19, Vite 8 (`@vitejs/plugin-react`, `@tailwindcss/vite`, `@vitejs/plugin-basic-ssl`), React Router 7, Recharts, jsPDF + `jspdf-autotable`, `qrcode`, `jsqr`
- **Backend:** Express 4, PostgreSQL (`pg`), `bcryptjs`, `jsonwebtoken`, `multer`, `cookie-parser`, `cors`, `dotenv`
- **Brand & Design System:** Custom `public/edu-erp-icon.svg` logo & favicon paired with the live weight-800 **`edu.erp`** wordmark (`#ff5a36` rounded-square dot), `Plus Jakarta Sans` + `JetBrains Mono` (reserved strictly for codes/IDs/rooms), **Creamy White Editorial** light theme (`#FCFBF7` canvas, `#F6F3EC` sidebar, `#FFFEFB` cards, `#EAE5DA` borders, `#1F1B16` ink, `#6B6258` muted, restrained `#B84A1B` terracotta accent, `#F5EFEA` soft highlight), **pure neutral carbon/graphite** dark mode (`#0A0A0A` canvas, `#0F0F0F` sidebar, `#141414` cards — zero blue/brown tint), WCAG AA verified contrast, collapsible desktop sidebar rail (`248px ↔ 72px`, click logo to expand when collapsed) and mobile slide-over sidebar drawer (no bottom tab bar), plus shared `Button` / `IconButton`, `PortalShell`, `PageHeader`, `CustomSelect`, `SegmentedControl`, `TableSortHeader`, `ConfirmDialog`, and `ChangePasswordDialog` components

## Repository Structure

```text
EDU.ERP/
├── frontend/
│   ├── .env.example                     # VITE_API_URL template
│   ├── index.html                       # Document metadata & color-scheme bootstrap
│   ├── public/edu-erp-icon.svg          # App logo & browser tab favicon
│   ├── vite.config.js                   # Dev (5173), HTTPS dev (5174), Preview (5175), /api proxy
│   └── src/
│       ├── main.jsx                     # BrowserRouter + AuthProvider
│       ├── App.jsx                      # Public + protected role-based route tree
│       ├── App.css & index.css          # Shared design tokens, light/dark themes, shell layout
│       ├── components/                  # ProtectedRoute
│       ├── context/                     # AuthContext + role routing helpers
│       ├── data/                        # Display fallback profile
│       ├── lib/
│       │   ├── api.js                   # Fetch wrapper, auto same-origin LAN/HTTPS resolution, refresh
│       │   ├── formatUtils.js           # Shared abbreviated-month date formatting helpers
│       │   ├── hodApi.js                # HOD API client (incl. paginated scores queue)
│       │   ├── facultyApi.js            # Faculty attendance, scores, materials API client
│       │   └── studentApi.js            # Student overview, attendance, QR scan, internal marks, results, materials, notifications
│       ├── models/
│       │   ├── Attendance/              # AttendanceDashboard, AttendanceModule, QrCheckInModal
│       │   ├── ExamResult/              # ResultModule, InternalAssessmentTab, OtherAssessmentTab, internalMarksUtils + Recharts & PDF marksheet
│       │   ├── Materials/               # MaterialsModule (current & previous semester revision)
│       │   └── Notifications/           # NotificationCenter drawer & single-subject popup
│       ├── pages/
│       │   ├── LoginPage.jsx            # Canonical `/` sign-in (email or enrollment number + Forgot password link)
│       │   ├── ForgotPasswordPage.jsx   # Static `/forgot-password` help placeholder
│       │   ├── RolePortalLanding.jsx    # Fallback portal view
│       │   ├── StudentDashboard.jsx     # Student Dashboard snapshot cards (+ StudentDashboard.css)
│       │   ├── admin/                   # Admin overview, academics, users/RBAC (bulk CSV import/delete), allocations, audit logs
│       │   ├── hod/                     # HOD dashboard, subjects & live allocations (/hod/subjects), faculty, assignments, timetable, attendance, marks verification
│       │   ├── faculty/                 # Faculty QR/manual attendance, recent sessions (/faculty/sessions), scores, materials
│       │   └── student/                 # Student portal shell & real-path navigation
│       ├── shared/                      # BrandLogo & BrandWordmark, Button, ChangePasswordDialog, PortalShell (collapsible rail + mobile drawer), PageHeader, CustomSelect, SegmentedControl,
│       │                                # TableSortHeader, ConfirmDialog, LiveAttendanceSessionCard, icons, theme, useDialogA11y
│       └── modules/registry.js          # Student module registry
├── backend/
│   ├── config/                          # PostgreSQL Pool + startup env validation
│   ├── controllers/                     # Auth, Admin, HOD, Faculty, Student, Materials, Notifications
│   ├── db/
│   │   ├── migrations/                  # 001–025 SQL migrations (025 adds schema for future external SEE marks; UI pending guide review)
│   │   └── seeds/                       # Roles, permissions, Ganpat BCA schemes & baseline users
│   ├── middleware/                      # Auth, RBAC, uploadMaterial, uploadStudentCsv, rateLimit, securityHeaders, errorHandler
│   ├── routes/                          # auth, admin, hod, faculty, student
│   ├── services/                        # Business logic, scheme profiles, terms, enrollments, CE approvals, attendance QR/GPS, materials, notifications, audit
│   ├── tests/                           # 17 test suites via Node test runner
│   ├── uploads/                         # Uploaded study materials (git-ignored)
│   ├── .env.example
│   └── server.js
├── .gitignore
└── README.md
```

## Getting Started

### 1. Backend

Prerequisites: **Node.js 18+** and **PostgreSQL 15+** running natively (configured for port `5434`; Docker is optional).

```bash
cd backend
cp .env.example .env
# Set DATABASE_URL, PORT, CLIENT_URL, JWT_SECRET, JWT_REFRESH_SECRET,
# and SEED_ADMIN_PASSWORD / SEED_STUDENT_PASSWORD in .env (replace all CHANGE_ME placeholders)
npm install
psql -h localhost -p 5434 -U postgres -c "CREATE DATABASE edu_erp;"
npm run migrate
npm run seed
npm run dev               # uses PORT from .env (5000 in .env.example)
```

If `psql` is not on `PATH`, call your PostgreSQL `bin\psql.exe` directly (for example `C:\Program Files\PostgreSQL\19\bin\psql.exe`). The backend refuses weak/placeholder JWT secrets in production and validates required env keys on startup.

Health check: `GET http://localhost:5000/api/health`

### 2. Frontend

```bash
cd frontend
cp .env.example .env      # set VITE_API_URL=http://localhost:5000
npm install
npm run dev               # http://localhost:5173
```

### Live Mobile QR & GPS Testing (HTTPS + `/api` Proxy)

Mobile browsers (Android Chrome & iOS Safari) require a secure `https://` context for **Camera (`getUserMedia`)** and **GPS (`navigator.geolocation`)**:

- `frontend/vite.config.js` proxies `/api` to `http://127.0.0.1:5000` and supports `VITE_HTTPS=true` (via `@vitejs/plugin-basic-ssl` on port `5174`) as well as production bundle preview (`npm run preview` on port `5175`) behind an HTTPS tunnel (`localhost.run`, `cloudflared`, etc.).
- `frontend/src/lib/api.js` automatically uses same-origin `/api` requests when opened over `https:` or a LAN/tunnel hostname so cookies and API calls stay on a single origin.

## Seed Accounts & Credentials

Students can sign in with **either** their email or enrollment number (for example `25032211001`). Faculty, HOD, and Admin sign in with their email:

| Role | Name | Email | Password Source (`backend/.env`) |
| --- | --- | --- | --- |
| Super Admin | System Super Admin | `admin@mpics.edu.in` | `SEED_ADMIN_PASSWORD` (replace `CHANGE_ME`) |
| HOD | Savan K. Patel (`SKP`) | `savan.patel@college.edu.in` | `SEED_HOD_PASSWORD` / `SEED_FACULTY_PASSWORD`, or randomly generated by `npm run seed` |
| Faculty | Nilesh B. Patel (`NBP`) & FAC-001..FAC-023 | `nilesh.patel@college.edu.in` | `SEED_FACULTY_PASSWORD`, or unique per-faculty random passwords printed once to stdout by `npm run seed` |
| Student | Student Name (`25032211001`) | `student@mpics.edu.in` *(or `25032211001`)* | `SEED_STUDENT_PASSWORD` (replace `CHANGE_ME`) |

Re-running `npm run seed` updates baseline credentials (printing any newly generated faculty/HOD passwords once to the terminal, never to a file) and the full RBAC matrix, and refuses to run under `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true` is set. `backend/.env.example` contains only `CHANGE_ME` placeholders.

## Scripts

### Frontend (`frontend/`)
- `npm run dev` — start Vite dev server (`http://localhost:5173`, or `https://localhost:5174` when `VITE_HTTPS=true`)
- `npm run build` — build production bundle into `dist/`
- `npm run preview` — preview `dist/` cleanly (`port: 5175` with `/api` proxy)
- `npm run lint` — run ESLint (`eslint .`)

### Backend (`backend/`)
- `npm run dev` — start with `nodemon` on `PORT`
- `npm start` — start Express API server
- `npm run migrate` — apply SQL migrations (`001`–`025`; `025_external_see_marks.sql` creates schema for upcoming external SEE marks without impacting existing features)
- `npm run seed` — seed roles, permissions, department/academic data, Ganpat BCA curriculum schemes, timetable, scores, attendance, results
- `npm test` — run unit test suites (`92` passing tests via `node --test`)

## Security & Attendance Integrity

- **Auth & Tokens:** Short-lived in-memory JWT access tokens; rotating `HttpOnly` refresh cookies scoped to `/api/auth`.
- **RBAC:** Every route enforces `requireRole` + `requirePermission`; `SUPER_ADMIN` cannot mark attendance or modify student grades.
- **Anti-Proxy QR Attendance:** Rotating short-window HMAC tokens (`EDUQR1.<sessionId>.<bucket>.<sig>`), Haversine GPS geofencing (no IP restriction so mobile data works), one-device-per-session hashing (`device_hash`), and **server + UI locking** so QR-verified `Present` records cannot be altered manually afterward.
- **Timezone Safety:** Session and attendance dates use `formatLocalDate()` rather than UTC `.toISOString().slice(0, 10)` so `DATE` columns stay aligned with local calendar days across positive UTC offsets.
- **Audit Trail:** Every auth action, CRUD operation, notification trigger, material upload, and attendance action logs inside `audit_logs` within the database transaction.

Never commit `backend/.env` or `frontend/.env`.

## Adding a Frontend Student Model

1. Create `frontend/src/models/<ModelName>/`.
2. Register it in `frontend/src/modules/registry.js` with `status: 'ready'` and a lazy-loaded component.
3. `StudentPortalShell` and `StudentDashboard` render it automatically.

## Production Checklist

- Set `NODE_ENV=production`, strong `JWT_SECRET` / `JWT_REFRESH_SECRET` (32+ chars), and production `DATABASE_URL`.
- Serve behind HTTPS (`Secure` refresh cookies enabled automatically in production) and configure `TRUST_PROXY` for accurate rate-limit IPs.
- Rewrite SPA routes to `frontend/dist/index.html` and persist `backend/uploads/` alongside PostgreSQL.
- Run `npm run migrate` and `npm test` in CI before deploying.
