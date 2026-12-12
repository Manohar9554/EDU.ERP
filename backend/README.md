# EDU.ERP Backend (College ERP API)

Node.js + Express + PostgreSQL REST API for authentication, RBAC, academic structure, class allocations, HOD workspace, Faculty classroom/lab execution, Student portal data, study material uploads, and student notifications.

## Prerequisites

- Node.js LTS (v18+)
- PostgreSQL 15+ installed and running natively (tested with PostgreSQL 19 on port `5434`)
- `psql` on `PATH` (or full path such as `C:\Program Files\PostgreSQL\19\bin\psql.exe`)

## Setup & Start

Native PostgreSQL is the primary setup for this project. Docker is optional.

1. Create the database (skip if it already exists):
   ```bash
   psql -h localhost -p 5434 -U postgres -c "CREATE DATABASE edu_erp;"
   ```
2. Copy `.env.example` to `.env` and fill in your local PostgreSQL connection string and secrets:
   ```bash
   cp .env.example .env
   ```
   Required keys include `PORT`, `CLIENT_URL`, `DATABASE_URL`, `JWT_SECRET`, `JWT_REFRESH_SECRET`, and `SEED_*_PASSWORD`. Generate secrets with:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Install dependencies, run migrations, and seed demo data:
   ```bash
   npm install
   npm run migrate
   npm run seed
   ```
4. Start the API server:
   ```bash
   npm run dev          # development (port from PORT in .env, nodemon)
   npm start            # production
   ```

Health check: `GET /api/health` — reports API and PostgreSQL connection status.

### Optional: Docker PostgreSQL

If you use your own PostgreSQL container, point `DATABASE_URL` in `.env` at its published port (for example `5433`). Never commit `.env`.

## Scripts

- `npm run dev` — nodemon development server
- `npm start` — production server
- `npm run migrate` — apply SQL migrations (`001`–`010`) from `db/migrations/`
- `npm run seed` — upsert roles, permissions, baseline academic data, demo accounts, timetable, scores, attendance, and results
- `npm test` — run unit tests (`tests/*.test.js`, 34 passing tests)

## Default Seed Accounts

| Role | Name | Email | Password env key (`backend/.env`) |
| --- | --- | --- | --- |
| Super Admin | System Super Admin | `admin@mpics.edu.in` | `SEED_ADMIN_PASSWORD` (example: `Admin@123`) |
| HOD | Savan K Patel (`SKP`) | `skp@mpics.edu.in` | `SEED_HOD_PASSWORD` (example: `Hod@1234`) |
| Faculty | Neha B Patel (`NBP`) | `nbp@mpics.edu.in` | `SEED_FACULTY_PASSWORD` (example: `Faculty@123`) |
| Student | Student Name (`25032211001`) | `student@mpics.edu.in` | `SEED_STUDENT_PASSWORD` (example: `Student@123`) |

Re-running `npm run seed` restores these passwords and the baseline RBAC matrix. The seed script refuses to run with `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true` is set.

## Security Model

- **Access token:** short-lived JWT (`Authorization: Bearer`), held in memory only by the frontend.
- **Refresh token:** `HttpOnly` cookie `mpics_refresh_token` scoped to `/api/auth`, rotated on every refresh, hashed in `refresh_tokens`, and revoked on logout.
- **Passwords:** bcrypt hashes with dummy compare on unknown emails.
- **RBAC:** permissions are resolved fresh from PostgreSQL on each request via `requireRole` and `requirePermission`.
- **Audit trail:** mutations and auth events write rows to `audit_logs` within the same transaction.
- **Rate limiting & headers:** brute-force protection on `POST /api/auth/login` (`LOGIN_RATE_LIMIT_*`) plus security headers and HSTS in production.

## Environment Variables

| Variable | Purpose |
| --- | --- |
| `PORT` | API port (required; set in `.env`) |
| `NODE_ENV` | `development` / `production` |
| `CLIENT_URL` | Allowed CORS origin (required; set in `.env`) |
| `TRUST_PROXY` | Number of reverse proxies in front of Express (default `0`) |
| `DATABASE_URL` | Full PostgreSQL connection string |
| `JWT_SECRET` | Access-token signing secret |
| `JWT_REFRESH_SECRET` | Refresh-token signing secret |
| `ACCESS_TOKEN_TTL` | Access-token lifetime (default `15m`) |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh-token lifetime (default `7`) |
| `LOGIN_RATE_LIMIT_*` | Login brute-force limits |
| `SEED_ADMIN_*`, `SEED_HOD_PASSWORD`, `SEED_FACULTY_PASSWORD`, `SEED_STUDENT_PASSWORD` | Demo seed credentials |

## Consistent Error Shape

All `4xx`/`5xx` errors return:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "Human readable explanation"
  }
}
```

## API Reference

### Auth (`/api/auth`)
- `POST /api/auth/login` — Body: `{ email, password }`. Returns `{ accessToken, user }` and sets the refresh cookie.
- `POST /api/auth/refresh` — Rotates the refresh token cookie and returns a fresh `{ accessToken, user }`.
- `POST /api/auth/logout` — Revokes the refresh token and clears the cookie.
- `GET /api/auth/me` — Bearer token required. Returns `{ user }` with `permissions[]`.

### Admin (`/api/admin`, `SUPER_ADMIN` / permission flags)
- `GET /api/admin/overview` (`admin:overview:read`)
- `GET /api/admin/roles`, `GET /api/admin/permissions`, `PUT /api/admin/roles/:id/permissions` (`rbac:*`)
- `GET/POST/PUT/DELETE /api/admin/departments` (`department:*`)
- `GET/POST/PUT/DELETE /api/admin/academic-years` (`academic_year:*`)
- `GET/POST/PUT/DELETE /api/admin/programs` (`program:*`)
- `GET/POST/DELETE /api/admin/divisions` (`division:*`), `POST/DELETE /api/admin/teaching-groups` (`division:*`)
- `GET/POST/PUT/DELETE /api/admin/subjects` (`subject:*`)
- `GET/POST/PUT/DELETE /api/admin/users` (`user:*`)
- `GET/POST/PUT/DELETE /api/admin/allocations` (`allocation:*`)
- `GET /api/admin/audit-logs` (`audit:read`)

### HOD (`/api/hod`, `HOD` role, scoped to HOD's department)
- `GET /api/hod/dashboard` (`analytics:hod:read`) — Department KPIs, needs-attention alerts, recent activity.
- `GET/POST/PUT /api/hod/faculty` (`user:read/create/update`) — Searchable department faculty directory, add/edit accounts, password reset (no role changes).
- `GET /api/hod/assignments/meta`, `GET/POST/PUT/DELETE /api/hod/assignments` (`allocation:*`) — Cascading assignment flow with weekly workload limit checks.
- `GET/POST/PUT/DELETE /api/hod/timetable`, `POST /api/hod/timetable/publish` (`timetable:*`) — Draft/published weekly slots with faculty, room, and division clash detection.
- `GET /api/hod/attendance/overview` (`attendance:read`), `PUT /api/hod/attendance/geofence` (`attendance:mark`), `POST /api/hod/attendance/sessions`, `GET /api/hod/attendance/sessions/:id`, `POST /api/hod/attendance/sessions/:id/close`, `PUT /api/hod/attendance/sessions/:id/manual` — Department attendance oversight, `< 75%` defaulters, geofence configuration, and overrides.

### Faculty (`/api/faculty`, `FACULTY` role)
- `GET /api/faculty/attendance/workspace` (`attendance:mark`) — Scheduled timetable periods + assigned allocations + GPS geofence settings.
- `POST /api/faculty/attendance/sessions`, `GET /api/faculty/attendance/sessions/:id`, `POST /api/faculty/attendance/sessions/:id/close`, `PUT /api/faculty/attendance/sessions/:id/manual` (`attendance:mark`) — Period-by-period QR (GPS latitude/longitude, no IP restriction) and manual roll-call attendance. Manual `A` triggers student absence/low-attendance alerts.
- `GET /api/faculty/scores/subjects`, `GET /api/faculty/scores/:allocationId` (`scores:manage`) — Assigned subjects, student roster, and current attendance slab marks.
- `PUT /api/faculty/scores/:allocationId/draft` (`scores:manage`) — Save draft silently (no student notification).
- `POST /api/faculty/scores/:allocationId/notify` (`scores:manage`) — Save draft and send `MARKS` notifications for entered/changed components.
- `POST /api/faculty/scores/:allocationId/submit`, `POST /api/faculty/scores/:allocationId/reopen` (`scores:manage`) — Lock sheet + notify students, or reopen for edits.
- `GET /api/faculty/materials` (`drive:read`), `POST/PUT/DELETE /api/faculty/materials` (`drive:manage`), `GET /api/faculty/materials/:id/download` (`drive:read`) — Study material upload (`multer`), unit organization, updates (sends `MATERIAL` notifications on upload).

### Student (`/api/student`, Bearer token required)
- `GET /api/student/overview`, `GET /api/student/profile` (`STUDENT` role)
- `GET /api/student/attendance` (`attendance:read_own`), `POST /api/student/attendance/qr-scan` (`STUDENT` + `attendance:read_own`) — Personal attendance analytics and GPS-verified QR check-in.
- `GET /api/student/results` (`scores:read_own`) — Semester grades, SGPA/CGPA, and progression chart data.
- `GET /api/student/materials`, `GET /api/student/materials/:id/download` (`drive:read`) — Browse and download materials across current and previous semesters.
- `GET /api/student/notifications`, `GET /api/student/notifications/:id/detail`, `POST /api/student/notifications/:id/read`, `POST /api/student/notifications/read-all` (`STUDENT` + `notice:read`) — Filtered notification feed with focused single-subject marks detail popup, attendance alerts (`A` / `< 75%`), and direct Materials redirect.

## Database Migrations (`db/migrations/`)

- `001_rbac_and_auth.sql` — `roles`, `permissions`, `role_permissions`, `users`, `refresh_tokens`, `audit_logs`
- `002_academic_structure.sql` — `departments`, `academic_years`, `programs`, `divisions`, `teaching_groups`, `subjects`, `faculty_profiles`, `student_profiles`, `class_allocations`
- `003_attendance_and_results.sql` — `attendance_records`, `exam_results`, `exam_result_courses`
- `004_hod_workspace.sql` — HOD permission grants
- `005_qr_manual_attendance.sql` — department geofence settings, `attendance_sessions`, `attendance_session_scans`
- `006_hod_timetable.sql` — `timetable_slots`, timetable permissions
- `007_timetable_linked_attendance.sql` — period-linked attendance sessions (`timetable_slot_id`)
- `008_faculty_internal_scores.sql` — `faculty_score_sheets`, `faculty_score_entries`
- `009_study_materials.sql` — `study_materials`
- `010_student_notifications.sql` — `student_notifications`

## Production Checklist

- Set `NODE_ENV=production` and strong JWT secrets (startup rejects weak values).
- Serve the API behind HTTPS so `Secure` refresh cookies work.
- Set `TRUST_PROXY` correctly for accurate client IPs.
- Use a managed PostgreSQL instance with backups and persist `backend/uploads/`.
- Run `npm run migrate` and `npm test` in CI before deploying.
