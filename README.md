# CampusFix 2.0

CampusFix is a campus issue-management application with separate student, staff, and administrator workflows. The student portal and staff/admin workspace are a single React application; both use the Express API and shared MongoDB database.

## Architecture

- `frontend/`: React 19 + Vite application, role-aware navigation and workflows.
- `backend/`: Express 5 API, Mongoose models, session authentication, authorization and uploads.
- MongoDB: shared storage for users, departments, complaints, notifications and messages.

## Local development (PowerShell)

Prerequisites: Node.js 22+, npm, and a MongoDB deployment. Transaction-dependent assignment, eligibility and department-membership changes require a replica set or sharded cluster. A standalone MongoDB instance can run basic flows but these protected mutations return `503 TRANSACTIONS_REQUIRED`. In development both `localhost:5173` and `127.0.0.1:5173` are accepted CORS origins; the frontend API client matches the API hostname to the hostname used to open the page.

1. In PowerShell, create `backend/.env` from the example with `Copy-Item backend/.env.example backend/.env`. Set `MONGODB_URI`, a random `JWT_SECRET` of at least 32 characters, and `CLIENT_ORIGIN=http://localhost:5173` in that local file. Keep it local and never commit it. Obtain your own MongoDB URI from your team's development Atlas project (including database user credentials and network access approval), or use a local MongoDB replica set for transaction-dependent workflows. Generate your own JWT secret; do not copy one from another developer. The backend loads `backend/.env` by file location. If Node's MongoDB SRV lookup is misconfigured on Windows, optionally set `MONGODB_DNS_SERVERS` there to a comma-separated list of DNS server IPs approved for your network; it is unset by default and affects only that backend process.
2. Install dependencies and start the API:

   ```powershell
   Set-Location .\backend
   npm install
   npm run dev
   ```

   The API listens on `http://localhost:4000`; readiness is `GET /api/health` and liveness is `GET /api/health/live`.
3. In another terminal, start the portal:

   ```powershell
   Set-Location .\frontend
   npm install
   npm run dev
   ```

   Vite serves `http://localhost:5173`. The frontend defaults to `http://localhost:4000/api`; set `VITE_API_URL` in `frontend/.env.local` when using another API URL.
4. Create the first local admin once, using the secure PowerShell instructions in [backend/README.md](backend/README.md#bootstrap-the-first-local-development-administrator). The seed refuses non-local database URIs and never promotes an existing account.
5. Sign in as admin, create departments and staff accounts, add active department memberships, then use student and staff accounts to exercise complaint submission, assignment, lifecycle, messaging and notifications.

## Local demo accounts

For a quick local walkthrough, use the dedicated development-only accounts below. The password is intentionally public and must never be used in production:

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin.demo@campusfix.local` | `CampusFix-Demo-Only-2026!` |
| Staff | `staff.demo@campusfix.local` | `CampusFix-Demo-Only-2026!` |
| Student | `student.demo@campusfix.local` | `CampusFix-Demo-Only-2026!` |

After creating your own `backend/.env` and configuring a development MongoDB database, run `npm run seed:demo` from `backend/`. The seed defaults to `localhost`/`127.0.0.1` database `campusfix`, refuses production mode and non-local databases without an explicit host/database confirmation, creates an active department mapping and staff membership, and is safe to rerun. It modifies only accounts bearing its internal demo marker and its own demo department; an existing non-demo account using a reserved demo email is left untouched and causes the seed to stop. See the backend README for the optional confirmation syntax when using your own non-production Atlas development database.

Admin signs in at `/admin/login` and has access to all admin routes. Staff signs in at `/staff/login` and is limited to active department/category scope, with status changes restricted to the assigned staff member. Students sign in at `/student/login` and retain owner-only complaint access. The demo password is public: never use these accounts outside local development and never run the demo seed against production.

The backend checks existing department code/category conflicts before creating its unique indexes. It also checks legacy notification event-key duplicates before creating the partial unique deduplication index. Existing records are not rewritten. A conflict prevents database readiness; resolve it through an explicitly reviewed data-maintenance procedure before restarting.

## AI provider (optional)

AI routes are server-side and return an unavailable response until configured. Set `AI_CHAT_COMPLETIONS_URL`, `AI_API_KEY`, and `AI_MODEL` in the backend deployment environment; optionally set `AI_TIMEOUT_MS`. Do not use frontend `VITE_*` variables for provider credentials. See [backend/README.md](backend/README.md#ai-assistance-m9-optional-provider) for request contracts and data-handling details. No live provider credentials are included in this repository.

## Tests and quality checks

Safe backend unit/service tests (excluding both integration suites that can use a configured database):

```powershell
Set-Location C:\Users\ASUS\CampusFix\backend
$safeTests = Get-ChildItem test -Filter '*.test.js' | Where-Object { $_.Name -notin @('mongodb.integration.test.js', 'http.integration.test.js') }
node --test --test-concurrency=1 @($safeTests.FullName)
```

Frontend tests, lint and production build:

```powershell
Set-Location C:\Users\ASUS\CampusFix\frontend
npm test
npm run lint
npm run build
```

The MongoDB integration suite can drop its configured test database. Run it only after confirming `TEST_MONGODB_URI` names a disposable isolated database. Do not point integration tests at a local or shared development/production database.

## Production configuration

- Set `NODE_ENV=production`, `PORT`, `MONGODB_URI`, `JWT_SECRET` (32+ random characters), `JWT_EXPIRES_IN`, `CLIENT_ORIGIN` (exact browser origin), and `COOKIE_SECURE=true` on the API host. Set `VITE_API_URL` to the HTTPS API base URL at frontend build time.
- Serve both apps over HTTPS. The session cookie is HttpOnly, Secure when configured, and SameSite Strict; deploy frontend/API on the same site (for example, sibling subdomains) so browser cookie policy permits credentialed requests. CORS allows the configured exact frontend origin.
- Run the API with `npm start` in `backend/`; serve the built `frontend/dist/` directory from a static host. Configure the static host to serve `index.html` for application routes.
- Verify API readiness with `/api/health` (HTTP 503 while MongoDB is disconnected); use `/api/health/live` for process liveness. Readiness includes required startup index validation.
- Ensure the MongoDB cluster supports transactions and that its network access rules permit the API host. The backend fails eligibility-changing operations closed if transactions are unavailable.
- Ensure the configured upload directory is persistent, writable and private. Back up MongoDB and uploaded evidence according to institutional retention policy.
- The built-in AI and auth rate limits use the process-local express-rate-limit memory store. For a multi-instance deployment, configure a shared rate-limit store before scaling horizontally.
- Do not run the first-admin seed in production. It is development-only and local-database-only.

## Known limitations and troubleshooting

- If `/api/health` reports a disconnected database, inspect the backend startup error and verify the configured MongoDB hostname, database name, credentials, Atlas network access list, and DNS SRV/TXT resolution. For a Node.js resolver issue on Windows, use only network-approved DNS IPs through the optional process-local `MONGODB_DNS_SERVERS` setting; do not hardcode public DNS servers or bypass TLS. The repository does not include a shared database URI.
- No AI provider is configured in this repository environment. AI features remain unavailable until valid provider settings are provisioned server-side.
- Notifications persist in MongoDB and are emitted after the underlying action rather than through a transactional outbox. A notification-storage outage can therefore lose an event; the core complaint action is not rolled back.
- Analytics department attribution uses current category mappings because historical department ownership is not stored. Staff metrics distinguish current assignment from resolution-cycle authorship.
- Browser role workflows and responsive layouts require manual verification in an environment with a reachable database and valid student/staff/admin accounts. Automated unit/API-contract tests do not replace that runtime verification.

## M1–M9 feature areas

Department management and staff memberships; department/category-scoped staff access; complaint assignment and reassignment; complaint lifecycle, resolution evidence and admin intervention; role-specific dashboards and analytics/CSV/PDF exports; persistent notifications and public complaint conversations; responsive portal and server-side optional AI assistance.

No production deployment has been performed.
