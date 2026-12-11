# EDU.ERP Backend (MPICS College ERP API)

Node.js + Express + PostgreSQL REST API for authentication, RBAC, academic structure, class allocations, Admin provisioning workflows, and the student attendance/results portal.

## Prerequisites

- Node.js LTS (v18+)
- PostgreSQL 15+ installed and running natively on this PC (tested with PostgreSQL 19 on port `5434`)
- `psql` on `PATH`. If it is not, use the full path to your PostgreSQL `bin` directory (on this PC: `C:\Program Files\PostgreSQL\19\bin\psql.exe`) or add it to `PATH`.

## Setup & Start

Native PostgreSQL is the primary setup for this project. Docker is optional.

1. Create the database (skip this if it already exists):
   ```bash
   psql -h localhost -p 5434 -U postgres -c "CREATE DATABASE edu_erp;"
   ```
   You will be prompted for the native `postgres` password. Do not commit it.

2. Copy the environment template and set the native connection string:
   ```bash
   cp .env.example .env
   ```
   Edit `.env` and set your real password:
   ```env
   DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5434/edu_erp
   ```
   Set `PORT`, `CLIENT_URL`, `JWT_SECRET`, and `JWT_REFRESH_SECRET` in the same file. The API has no hardcoded port, database, or password fallbacks; all runtime values come from `.env`.
   Generate secrets with:
   ```bash
   node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
   ```

3. Install dependencies:
   ```bash
   npm install
   ```

4. Apply migrations and seed the database:
   ```bash
   npm run migrate
   npm run seed
   ```

5. Start the API server:
   ```bash
   npm run dev          # development (port from PORT in .env, nodemon)
   npm start            # production
   ```

Health check: `GET /api/health` — reports API and database status.

The API reads the entire database connection from `DATABASE_URL`; no host, port, database name, or password is hardcoded in the application code.

### Optional: Docker PostgreSQL

If you prefer Docker, publish the container's PostgreSQL port and point `DATABASE_URL` at it. For example, a container publishing `5433`:

```env
DATABASE_URL=postgresql://postgres:YOUR_PASSWORD@localhost:5433/edu_erp
```

Use only a container you own. This project does not create, remove, or prune Docker resources, and you should never run destructive Docker commands against shared containers.

## Scripts

- `npm run dev` — nodemon development server
- `npm start` — production server
- `npm run migrate` — apply SQL migrations from `db/migrations`
- `npm run seed` — upsert baseline roles, permissions, department, programs, demo users, attendance, and exam results
- `npm test` — run unit tests with the Node test runner

## Default Seed Accounts

| Role | Email | Password |
| --- | --- | --- |
| Super Admin | `admin@mpics.edu.in` | `SEED_ADMIN_PASSWORD` from `.env` (example: `Admin@123`) |
| HOD (SKP) | `skp@mpics.edu.in` | `SEED_HOD_PASSWORD` from `.env` (example: `Hod@1234`) |
| Demo Student | `student@mpics.edu.in` | `SEED_STUDENT_PASSWORD` from `.env` (example: `Student@123`) |

The seed is authoritative for demo credentials: re-running it resets these passwords, restores the role/permission matrix, and keeps the seeded academic structure, attendance records, and exam results. The three seed passwords and the database connection are read from `.env`; there are no password or connection fallbacks in code. It refuses to run when `NODE_ENV=production` unless `SEED_ALLOW_PRODUCTION=true` is explicitly set.

## Security Model

- **Access token:** JWT (default 15 min) sent as `Authorization: Bearer`. The frontend keeps it in memory only.
- **Refresh token:** `HttpOnly` cookie `mpics_refresh_token` scoped to `/api/auth`, rotated on every refresh, hashed in `refresh_tokens`, and revoked on logout.
- **Passwords:** bcrypt hashes; unknown-email responses use a dummy compare to reduce timing-based account enumeration.
- **RBAC:** every `/api/admin` route requires a valid token plus an explicit permission flag. Student routes require a valid token, the `STUDENT` role for profile/overview, and `attendance:read_own` / `scores:read_own` for personal data. Permission lists are resolved fresh from PostgreSQL on each request.
- **Audit trail:** every create, update, delete, login, and logout writes to `audit_logs`, inside the same transaction as the change.
- **Rate limiting:** `POST /api/auth/login` is limited per IP and per IP+email. Defaults: 10 attempts per account and 100 per IP per 15 minutes. Configure with `LOGIN_RATE_LIMIT_WINDOW_MINUTES`, `LOGIN_RATE_LIMIT_MAX`, and `LOGIN_RATE_LIMIT_IP_MAX`.
- **Security headers:** `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, `Permissions-Policy`; HSTS in production.
- **Config validation:** required environment variables (including `PORT`, `CLIENT_URL`, and `DATABASE_URL`) are checked at startup. Production refuses weak or placeholder JWT secrets.

Rate-limit buckets are in-memory and per process. When running multiple API instances, also enforce a shared limit at the reverse proxy or gateway.

## Environment Variables

| Variable | Purpose |
| --- | --- |
| `PORT` | API port (required; set in `.env`) |
| `NODE_ENV` | `development` / `production` |
| `CLIENT_URL` | Allowed CORS origin (required; set in `.env`) |
| `TRUST_PROXY` | Number of reverse proxies in front of Express (default `0`) |
| `DATABASE_URL` | Full PostgreSQL connection string, e.g. `postgresql://postgres:YOUR_PASSWORD@localhost:5434/edu_erp` |
| `JWT_SECRET` | Access-token signing secret |
| `JWT_REFRESH_SECRET` | Refresh-token signing secret |
| `ACCESS_TOKEN_TTL` | Access-token lifetime (default `15m`) |
| `REFRESH_TOKEN_TTL_DAYS` | Refresh-token lifetime (default `7`) |
| `LOGIN_RATE_LIMIT_*` | Login brute-force limits |
| `SEED_ADMIN_*` | Initial Super Admin credentials for seeding |
| `SEED_HOD_PASSWORD` | HOD demo password written by `npm run seed` |
| `SEED_STUDENT_PASSWORD` | Student demo password written by `npm run seed` |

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

`429` responses also include a `Retry-After` header and `details.retryAfterSeconds`.

## API Reference

### Auth (`/api/auth`)

- `POST /api/auth/login` — Body: `{ email, password }`. Returns `{ accessToken, user }` and sets the `HttpOnly` refresh cookie.
- `POST /api/auth/refresh` — Reads the refresh cookie, rotates the DB token, and returns `{ accessToken, user }`.
- `POST /api/auth/logout` — Revokes the refresh token and clears the cookie.
- `GET /api/auth/me` — Bearer token required. Returns `{ user }` with resolved `permissions[]`.

### HOD (`/api/hod`, Bearer token required)

All HOD routes require the `HOD` role. They resolve the signed-in HOD's department and scope queries to it.

- `GET /api/hod/dashboard` (`analytics:hod:read`) — Department KPIs, needs-attention items, and recent audit activity.
- `GET /api/hod/faculty` (`user:read`) — Searchable Faculty/HOD directory scoped to the signed-in HOD's department. Optional query: `q`. Includes profile fields and allocation workload.
- `POST /api/hod/faculty` (`user:create`) — Create an active/inactive **FACULTY** account in the HOD's department. Required: `name`, `email`, `password`, `shortCode`. Optional: `designation`, `maxWeeklyHours`, `phone`, `isActive`. Passwords are bcrypt-hashed.
- `PUT /api/hod/faculty/:id` (`user:update`) — Update name, email, short code, designation, weekly capacity, phone, active status, and optionally reset password. Optional password reset requires at least 6 characters. Scope is restricted to faculty in the HOD's department. **Role changes are not permitted.**
- All Faculty Accounts create/update actions write `audit_logs`. No delete endpoint is added in this module.

### Student (`/api/student`, Bearer token required)

- `GET /api/student/profile` (`STUDENT` role) — Roll number, program, department, semester, division, teaching group, and academic year.
- `GET /api/student/overview` (`STUDENT` role) — Hub summary: current-semester attendance percentage and latest declared result.
- `GET /api/student/attendance` (`attendance:read_own`) — Day-wise attendance records plus semester start year and term.
- `GET /api/student/results` (`scores:read_own`) — Filter options, subject-wise grades, SGPA/CGPA, and semester progression. Optional query: `year`, `semester`, `session`.

### Admin (`/api/admin`, Bearer access token + permission flag required)

- `GET /api/admin/overview` (`admin:overview:read`) — Entity counts, active academic year, recent `audit_logs`.
- `GET /api/admin/roles` (`rbac:read`), `GET /api/admin/permissions` (`rbac:read`), `PUT /api/admin/roles/:id/permissions` (`rbac:manage`)
- `GET/POST/PUT/DELETE /api/admin/departments` (`department:*`)
- `GET/POST/PUT/DELETE /api/admin/academic-years` (`academic_year:*`)
- `GET/POST/PUT/DELETE /api/admin/programs` (`program:*`)
- `GET/POST/DELETE /api/admin/divisions` (`division:read/create/delete`), `POST/DELETE /api/admin/teaching-groups` (`division:create/delete`)
- `GET/POST/PUT/DELETE /api/admin/subjects` (`subject:*`)
- `GET/POST/PUT/DELETE /api/admin/users` (`user:*`)
- `GET/POST/PUT/DELETE /api/admin/allocations` (`allocation:*`)
- `GET /api/admin/audit-logs` (`audit:read`)

## Database

- `db/migrations/001_rbac_and_auth.sql` — roles, permissions, role_permissions, users, refresh_tokens, audit_logs.
- `db/migrations/002_academic_structure.sql` — departments, academic_years, programs, divisions, teaching_groups, subjects, faculty_profiles, student_profiles, class_allocations.
- `db/migrations/003_attendance_and_results.sql` — attendance_records, exam_results, exam_result_courses.
- `db/seeds/seed.js` — baseline RBAC matrix, MPICS department, academic years, BCA programs/divisions/subjects, HOD and demo student, plus Semester 1–3 results and Semester 3 attendance.

## Production Checklist

- Set `NODE_ENV=production` and strong JWT secrets (startup rejects weak values).
- Serve the API behind HTTPS so `Secure` refresh cookies work.
- Set `TRUST_PROXY` correctly for accurate client IPs.
- Use a managed PostgreSQL instance with backups.
- Add a shared rate limit at the proxy if running more than one API process.
- Run `npm run migrate` and `npm test` in CI before deploying.
