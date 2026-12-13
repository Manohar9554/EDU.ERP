# EDU.ERP Backend (College ERP API)

Node.js + Express + PostgreSQL REST API for authentication, RBAC, academic structure, class allocations, HOD workspace, Faculty classroom/lab execution, Student portal data, study material uploads, and student notifications.

## Prerequisites

- **Node.js LTS** (v18+)
- **PostgreSQL 15+** running natively (tested on PostgreSQL 19, port `5434`; Docker is optional)
- `psql` on `PATH` (or full path, e.g. `C:\Program Files\PostgreSQL\19\bin\psql.exe`)

## Setup & Start

1. Create the database (skip if already created):
   ```bash
   psql -h localhost -p 5434 -U postgres -c "CREATE DATABASE edu_erp;"
   ```
2. Copy `.env.example` to `.env` and fill in your PostgreSQL connection string and secrets:
   ```bash
   cp .env.example .env
   ```
   Generate secrets with:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```
3. Install dependencies, migrate, and seed:
   ```bash
   npm install
   npm run migrate
   npm run seed
   ```
4. Start the API:
   ```bash
   npm run dev          # development (nodemon, port from .env)
   npm start            # production
   ```

Health check: `GET /api/health` — verifies Express + PostgreSQL connectivity.

## Scripts

- `npm run dev` — nodemon development server
- `npm start` — production server
- `npm run migrate` — apply SQL migrations (`001`–`010`) from `db/migrations/`
- `npm run seed` — upsert roles, permissions, department/academic data, demo accounts, timetable, scores, attendance, and results
- `npm test` — run all **35 unit tests across 8 suites** (`tests/*.test.js`)

## Default Seed Accounts

Students can log in via `POST /api/auth/login` using **either** their `email` or their enrollment/roll number (e.g. `25032211001`) in the `email` field.

| Role | Name | Email / Login | Password env key (`backend/.env`) |
| --- | --- | --- | --- |
| Super Admin | System Super Admin | `admin@mpics.edu.in` | `SEED_ADMIN_PASSWORD` (required, no fallback default) |
| HOD | Savan K Patel (`SKP`) | `skp@mpics.edu.in` | `SEED_HOD_PASSWORD` (optional; random password printed once if omitted) |
| Faculty | Neha B Patel (`NBP`) | `nbp@mpics.edu.in` | `SEED_FACULTY_PASSWORD` (optional; random per-faculty password printed once if omitted) |
| Student | Student Name (`25032211001`) | `student@mpics.edu.in` or `25032211001` | `SEED_STUDENT_PASSWORD` (required, no fallback default) |

Re-running `npm run seed` applies the configured/generated passwords and baseline RBAC matrix, and refuses to run under `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true` is set. Never commit `.env` or redirect generated passwords to a file.

## Security & Integrity Model

- **Access token:** short-lived JWT (`Authorization: Bearer`), held in memory only by the frontend.
- **Refresh token:** `HttpOnly` cookie `mpics_refresh_token` scoped to `/api/auth`, rotated on every refresh, hashed in `refresh_tokens`, and revoked on logout.
- **Passwords:** `bcryptjs` hashes with dummy comparison on missing accounts.
- **RBAC:** Fresh role + permission lookup from PostgreSQL on each request via `requireRole` and `requirePermission`.
- **QR Attendance Integrity:** Rotating HMAC payloads (`EDUQR1.<sessionId>.<bucket>.<sig>`), Haversine GPS geofencing (no IP restriction), one-device-per-session hashing (`device_hash`), timezone-safe `formatLocalDate()` dates, and server-side immutability so `marked_via = 'QR'` `Present` scans cannot be overwritten manually.
- **CORS:** Strictly restricted to `CLIENT_URL` in production; permits local/LAN development origins (`localhost`, `127.0.0.1`, RFC1918 LAN IPs) in `development`.
- **Audit trail:** All auth events and create/update/delete operations insert into `audit_logs` inside the same database transaction.

## Environment Variables

| Variable | Purpose |
| --- | --- |
| `PORT` | API port (required; `5000` in `.env.example`) |
| `NODE_ENV` | `development` / `production` |
| `CLIENT_URL` | Allowed CORS origin in production |
| `TRUST_PROXY` | Reverse proxy hop count (`0` default) |
| `DATABASE_URL` | Full PostgreSQL connection string |
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | Signing secrets (32+ non-placeholder chars required in production) |
| `ACCESS_TOKEN_TTL`, `REFRESH_TOKEN_TTL_DAYS` | Token lifetimes (`15m`, `7`) |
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
- `POST /api/auth/login` — Body: `{ email, password }` (`email` accepts email address or student enrollment/roll number).
- `POST /api/auth/refresh` — Rotates the refresh cookie and returns `{ accessToken, user }`.
- `POST /api/auth/logout` — Revokes refresh token and clears cookie.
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

### HOD (`/api/hod`, `HOD` role, department-scoped)
- `GET /api/hod/dashboard` (`analytics:hod:read`)
- `GET/POST/PUT /api/hod/faculty` (`user:read/create/update`) — Add/edit department faculty and reset passwords (role changes disallowed).
- `GET /api/hod/assignments/meta`, `GET/POST/PUT/DELETE /api/hod/assignments` (`allocation:*`) — Workload limit checks & class assignments.
- `GET/POST/PUT/DELETE /api/hod/timetable`, `POST /api/hod/timetable/publish` (`timetable:*`) — Draft/published weekly slots with clash checks.
- `GET /api/hod/attendance/overview` (`attendance:read`), `PUT /api/hod/attendance/geofence` (`attendance:mark`), `POST /api/hod/attendance/sessions`, `GET /api/hod/attendance/sessions/:id`, `POST /api/hod/attendance/sessions/:id/close`, `PUT /api/hod/attendance/sessions/:id/manual` — Attendance oversight, `< 75%` defaulters, geofence, and manual overrides (locked QR `Present` rows cannot be overwritten).

### Faculty (`/api/faculty`, `FACULTY` role)
- `GET /api/faculty/attendance/workspace` (`attendance:mark`) — Scheduled timetable periods, allocations, geofence, live session roster counts.
- `POST /api/faculty/attendance/sessions`, `GET /api/faculty/attendance/sessions/:id`, `POST /api/faculty/attendance/sessions/:id/close`, `PUT /api/faculty/attendance/sessions/:id/manual` (`attendance:mark`) — Period-by-period QR (GPS, no IP restriction) & manual roll call. Manual `A` triggers student absence/low-attendance alerts; QR-verified `P` rows stay locked.
- `GET /api/faculty/scores/subjects`, `GET /api/faculty/scores/:allocationId` (`scores:manage`)
- `PUT /api/faculty/scores/:allocationId/draft` (`scores:manage`) — Silent draft save.
- `POST /api/faculty/scores/:allocationId/notify` (`scores:manage`) — Save draft + notify students of newly entered/changed components.
- `POST /api/faculty/scores/:allocationId/submit`, `POST /api/faculty/scores/:allocationId/reopen` (`scores:manage`)
- `GET /api/faculty/materials` (`drive:read`), `POST/PUT/DELETE /api/faculty/materials` (`drive:manage`), `GET /api/faculty/materials/:id/download` (`drive:read`)

### Student (`/api/student`, Bearer token required, `STUDENT` role enforced)
- `GET /api/student/overview`, `GET /api/student/profile` (`STUDENT`)
- `GET /api/student/attendance`, `POST /api/student/attendance/qr-scan` (`STUDENT` + `attendance:read_own`)
- `GET /api/student/results`, `GET /api/student/internal-marks` (`STUDENT` + `scores:read_own`)
- `GET /api/student/materials`, `GET /api/student/materials/:id/download` (`STUDENT` + `drive:read`)
- `GET /api/student/notifications`, `GET /api/student/notifications/:id/detail`, `POST /api/student/notifications/:id/read`, `POST /api/student/notifications/read-all` (`STUDENT` + `notice:read`)

## Database Migrations (`db/migrations/`)

- `001_rbac_and_auth.sql` — `roles`, `permissions`, `role_permissions`, `users`, `refresh_tokens`, `audit_logs`
- `002_academic_structure.sql` — `departments`, `academic_years`, `programs`, `divisions`, `teaching_groups`, `subjects`, `faculty_profiles`, `student_profiles`, `class_allocations`
- `003_attendance_and_results.sql` — `attendance_records`, `exam_results`, `exam_result_courses`
- `004_hod_workspace.sql` — HOD permission grants
- `005_qr_manual_attendance.sql` — department geofence columns, `attendance_sessions`, `attendance_session_scans`
- `006_hod_timetable.sql` — `timetable_slots`, timetable permissions
- `007_timetable_linked_attendance.sql` — period-linked attendance sessions (`timetable_slot_id`)
- `008_faculty_internal_scores.sql` — `faculty_score_sheets`, `faculty_score_entries`
- `009_study_materials.sql` — `study_materials`
- `010_student_notifications.sql` — `student_notifications`

## Production Checklist

- Set `NODE_ENV=production` and strong JWT secrets (startup rejects weak values).
- Serve behind HTTPS so `Secure` refresh cookies work, and configure `TRUST_PROXY`.
- Use managed PostgreSQL with backups and persist `backend/uploads/`.
- Run `npm run migrate` and `npm test` in CI before deploying.
