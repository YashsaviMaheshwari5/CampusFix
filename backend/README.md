# CampusFix backend

## Local demo accounts

The optional demo seed uses these development-only credentials (the same password for all three):

| Role | Email | Password |
| --- | --- | --- |
| Admin | `admin.demo@campusfix.local` | `CampusFix-Demo-Only-2026!` |
| Staff | `staff.demo@campusfix.local` | `CampusFix-Demo-Only-2026!` |
| Student | `student.demo@campusfix.local` | `CampusFix-Demo-Only-2026!` |

The password is intentionally public and must never be used in production. The script uses the existing bcrypt password helper and login/session flow. It creates active accounts with the fixed roles, plus an active department/category mapping and staff membership. Students have no staff membership. The Admin role can use admin routes; Staff is restricted by the existing persisted department/category and assignment policies; Students retain ownership-based complaint access.

Copy `.env.example` to `.env`, set your own development `MONGODB_URI` and `JWT_SECRET`, and start the database before seeding. From this directory run:

```powershell
npm run seed:demo
```

By default, this accepts only `mongodb://localhost` or `127.0.0.1` with database `campusfix`, and only when `NODE_ENV=development`. To seed your own non-production Atlas development database deliberately, first verify the target in your private `.env`, then pass both the explicit opt-in and exact sanitized target (never include credentials):

```powershell
npm run seed:demo -- --allow-nonlocal-demo-db --confirm-target your-atlas-host.example/campusfix
```

Replace the example host and database with your own target. Production mode is always refused, even with the opt-in flags. The seed never prints connection strings or secrets. It creates or updates only the three dedicated demo identities previously created by this seed and its marker-owned `DEMOOPS` department; if a non-demo account already occupies one of the reserved emails or department code, the seed stops without changing that record. Other users, admin credentials, complaints and application data are not changed. It does not run automatically.

Development CORS allows both `http://localhost:5173` and `http://127.0.0.1:5173` so either Vite loopback URL works. `CLIENT_ORIGINS` can explicitly provide a comma-separated origin allowlist; when set, it is used exactly. In other environments only the configured origin is allowed. The frontend's default API hostname follows the page hostname, keeping cookie requests on the same local site.

## Optional MongoDB SRV DNS resolver

The backend normally leaves Node's system DNS resolver unchanged. On Windows systems where Node's SRV/TXT resolver is pointed at an unusable loopback DNS endpoint, set `MONGODB_DNS_SERVERS` in the private `backend/.env` to a comma-separated list of DNS server IP addresses verified for that network (for example, a resolver already approved and tested by the operator). The backend applies this only inside its Node process before Mongoose connects. It is unset by default, does not change Windows settings, and does not change MongoDB TLS/authentication or the configured URI. It affects Node DNS `resolve*` calls, including MongoDB SRV/TXT discovery, not `dns.lookup`. Do not commit real resolver configuration if it is environment-specific.

## AI assistance (M9, optional provider)

AI routes require an authenticated session. Knowledge Base Q&A is available to signed-in users; aggregate insights are admin-only. Student-side complaint classification and writing assistance have been removed. `/api/ai/*` has a limit of 12 requests per client IP per 15 minutes. Complaint messages, internal notes, evidence, names, emails, and identifiers are not included in provider requests. Admin insights use aggregate analytics only. Knowledge Q&A retrieves from the local institutional article corpus in `src/services/knowledgeArticles.js`; if no article matches, it explains that without calling an AI provider.

Configure an OpenAI Chat Completions-compatible provider on the backend only using `AI_CHAT_COMPLETIONS_URL` (full endpoint URL), `AI_API_KEY`, and `AI_MODEL`; optionally set `AI_TIMEOUT_MS` (1000–30000, default 15000). No provider is configured by default. Until all three required values are set, AI features return `503 AI_UNAVAILABLE`, with no fabricated output. Environment configuration is read once when the backend process starts; restart a process launched with `node src/server.js`, and the development Nodemon command watches `.env` and restarts automatically. Production requires HTTPS. Never put the API key in frontend `VITE_*` variables or commit it. Provider responses are parsed and validated against source and response-shape allowlists before returning to clients.

Example authenticated JSON requests:

```http
POST /api/ai/knowledge-answer
{"question":"What details should I include in a maintenance complaint?"}

POST /api/admin/ai/insights
{"from":"2026-01-01","to":"2026-01-31","bucket":"week","compare":"true"}
```

## Bootstrap the first local development administrator

The bootstrap script is an explicit, one-time command. It runs only when `NODE_ENV=development` and `MONGODB_URI` points to `localhost` or `127.0.0.1` with database `campusfix`. It refuses to run if an administrator already exists or if `ADMIN_EMAIL` belongs to any account. It never promotes an existing account. The password is hashed with the same bcrypt helper used by normal authentication.

In PowerShell, configure the environment in the current terminal and run the seed from the backend folder:

```powershell
Set-Location .\backend # from the repository root
$env:NODE_ENV = 'development'
$env:MONGODB_URI = 'mongodb://127.0.0.1:27017/campusfix'
$env:ADMIN_NAME = Read-Host 'Administrator full name'
$env:ADMIN_EMAIL = Read-Host 'Administrator email'
$adminPasswordSecure = Read-Host 'Administrator password' -AsSecureString
$adminPasswordPointer = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($adminPasswordSecure)
try {
  $env:ADMIN_PASSWORD = [Runtime.InteropServices.Marshal]::PtrToStringBSTR($adminPasswordPointer)
} finally {
  [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($adminPasswordPointer)
}
npm run seed:admin
Remove-Item Env:ADMIN_PASSWORD
Remove-Item Env:ADMIN_NAME
Remove-Item Env:ADMIN_EMAIL
```

The seed prints only a generic success message; it does not print the email, password, hash, or MongoDB URI. If it reports that the email is already in use, it leaves that account unchanged. If an administrator already exists, the script refuses to create another one.

To verify the new account in MongoDB Compass, connect to `mongodb://127.0.0.1:27017`, open `campusfix` → `users`, and filter with:

```json
{ "email": "the-admin-email-you-entered", "role": "admin" }
```

Confirm the returned document has `role: "admin"` and `active: true`. The document stores a password hash; the plaintext password is never stored.

## Staff complaint eligibility consistency

Complaint assignment and staff status changes run in MongoDB transactions. Each protected transaction writes the active department and staff account documents before its complaint compare-and-set. Department deactivation/category changes and staff deactivation/membership changes write those same eligibility documents in transactions. MongoDB write conflicts therefore abort or retry one side; on retry, assignment and status logic rechecks the current persisted eligibility and assignee. Complaint compare-and-set filters also match category, assignee, status, and `__v` so stale complaint state cannot be silently overwritten.

These guarantees require a MongoDB replica set or sharded cluster with transaction support. If the server rejects transactions, eligibility-changing operations fail closed with HTTP 503; the backend does not fall back to sequential validation. The repository's local example URI is a standalone MongoDB URI, so local setups using that example must enable a replica set before exercising assignments, staff status changes, staff creation with memberships, staff membership changes, staff deactivation, or department deactivation/category changes. The deployment URI shape by itself does not prove transaction support; verify the actual server topology in the target environment before rollout. Mocked tests validate the transaction calls and conditional filters but do not establish MongoDB's runtime conflict behavior.

## Resolution submission and student decisions (M4.2)

`POST /api/staff/complaints/:id/resolutions` is available to authenticated staff. The caller must be the complaint's current assignee, have an active account and active membership, and remain eligible through an active department mapped to the complaint category. The complaint must be `In Progress`.

```json
{ "summary": "Replaced the damaged valve and verified the water flow." }
```

The endpoint appends a pending resolution cycle and the `Resolved` status-history entry in the same transaction and complaint compare-and-set. A stale complaint returns HTTP 409 (`STALE_RESOLUTION`); a missing/inactive staff scope is hidden as 404, and a non-assignee receives 403. Transaction support is required; unsupported MongoDB deployments fail closed with HTTP 503.

`POST /api/complaints/:id/resolution-response` is available only to the authenticated student who owns the complaint. The complaint must be `Resolved`, and `resolutionId` must identify its pending cycle.

Confirm a resolution:

```json
{ "resolutionId": "507f191e810c19729de860a4", "decision": "confirm" }
```

Request more work:

```json
{ "resolutionId": "507f191e810c19729de860a4", "decision": "request_rework", "reworkNote": "The room still has a leak." }
```

Confirmation records the student's attribution and closes the complaint. A rework request records attribution and the note, then reopens the complaint; the public status-history note only states that more work was requested. The cycle decision, complaint status, status history, and version update use one conditional document update. Invalid bodies return HTTP 400; wrong lifecycle state, duplicate decisions, or stale concurrent decisions return HTTP 409. Non-owners receive 403 and unknown cycles return 404. Assignment history is never included in student responses.

## Resolution evidence and administrator interventions (M4.3)

The staff resolution submission endpoint accepts optional multipart image files in the `evidence` field, together with the required `summary` text field. It reuses complaint-image validation and storage: at most 3 files, 5 MiB per file, JPEG/PNG/GIF/WebP extensions and MIME types must agree, and the file signature is checked. Staff eligibility and current assignment are checked before Multer writes files, then rechecked transactionally before the resolution metadata and status are committed. Failed validation or database writes remove the uploaded files. Complaint details expose evidence IDs and safe display metadata, never the storage key or filesystem path.

Download resolution evidence using its opaque cycle and evidence IDs:

`GET /api/complaints/:id/resolutions/:resolutionId/evidence/:evidenceId`

Access is allowed to the complaint owner, an admin, or active staff with current department/category access. Unrelated students receive 403; out-of-scope staff receive 404. Complaint deletion removes both complaint attachments and resolution evidence files with safe best-effort cleanup.

Administrators may reopen a `Closed` or `Rejected` complaint with a reason:

```json
{ "action": "reopen", "reason": "A safety inspection found the reported issue is still present." }
```

`POST /api/admin/complaints/:id/interventions` records an embedded intervention ID, action, reason, authenticated admin actor, timestamp, prior status, and resulting status, while atomically changing status and appending status history with a version/status compare-and-set. Stale interventions return HTTP 409. Only admins can access the endpoint and intervention history is omitted from student and staff responses.

Administrative `close` overrides are intentionally unsupported: the current lifecycle requires the complaint owner to confirm a pending resolution before closure. Requests with `action: "close"` return HTTP 409 (`ADMIN_CLOSE_NOT_SUPPORTED`). Ordinary status routes continue to reject intervention-only transitions.

## Complaint dashboards and list filters (M4.5)

`GET /api/dashboard/stats` returns exact aggregates for the authenticated user's scope: student ownership, staff active department/category scope, or global admin access. Its stable response includes `total`, per-status counts (`byStatus` and the existing named aliases), `assigned`, `unassigned`, `assignedToMe`, and `breakdowns` for category, priority, active department mappings (including an unmapped/inactive bucket), resolution-cycle decisions, and the latest six months with activity. Resolution outcomes contain counts only; no resolution notes, evidence keys, or assignment history are returned.

The complaint list endpoint retains its pagination contract and additionally accepts `from`/`to` (`YYYY-MM-DD`, inclusive UTC date bounds), `assignment` (`assigned`, `unassigned`, or staff-only-to-self `mine`), `department` (active department ID, admin only), `unmappedDepartment=true` (admin only), and `resolutionDecision` (`pending`, `confirmed`, `rework_requested`). Title/description search continues to use the complaint text index; a 24-character hexadecimal search is treated as an exact complaint ID. Student owner and staff department/category scopes remain applied before these filters, and the same final filter is used for page rows and total counts.

## Admin analytics and reports (M5)

The admin navigation includes **Analytics & Reports**. These endpoints require an authenticated `admin` role:

- `GET /api/admin/analytics/overview?from=2026-01-01&to=2026-01-31&bucket=day&compare=true`
- `GET /api/admin/reports/complaints.csv` with the same filters
- `GET /api/admin/reports/analytics.pdf` with the same filters

The required date range is inclusive UTC, maximum 365 days. Optional filters are `departmentId` (an active department), `category`, `status`, `priority`, and `bucket` (`day`, `week`, or `month`). `compare` defaults to `true` and accepts `true` or `false`. A category supplied with a department must belong to that active department. Overview and both exports share these validated filters and cohort rules.

Metrics count unique complaints created in the selected period. Resolution rate is current `Closed` complaints divided by all complaints created in that cohort; `Resolved` remains awaiting student confirmation, and `Rejected` is separate. Open backlog is `Submitted`, `Acknowledged`, `In Progress`, and `Reopened`. Average acknowledgement is creation to first acknowledgement history event; average time to resolution is creation to first resolution submission. Both are one sample per complaint and include their sample count. Multiple resolution cycles are counted only in cycle outcome/staff contribution measures, never as additional complaints. Current assigned workload uses the current assignee; historical staff contribution uses `resolutionHistory.submittedBy`, with those measures displayed separately.

Department and category analytics use current active category mappings and explicitly group unavailable historical classification as unmapped/inactive; the schema does not record historical category-to-department ownership. CSV exports only complaint ID/title, category and its current department classification, priority, current status, UTC creation/closure timestamps, and current staff display name. It excludes descriptions, private notes, evidence metadata/storage keys, credentials, and student contact data. CSV values are quoted and spreadsheet formula prefixes neutralized. PDF reports contain summaries, visual charts and bounded comparison tables; when a table has more rows than fit, the report identifies the additional rows as available in the CSV.

## Staff operations and admin workload (M6)

`GET /api/staff/dashboard/operations` requires an authenticated active staff account. Complaint counts and worklists are restricted to the staff member's current active department memberships and mapped categories, and personal workload lists further require `assignedTo` to match the authenticated staff account. The response includes exact assigned status counts, recent assignments (last seven days), pending acknowledgement, acknowledged, in-progress, awaiting-confirmation, reopened, recently updated lists, ageing and update-recency buckets, and resolution-cycle contributions. New-assignment list drill-down can use `GET /api/complaints?assignment=mine&assignedSince=2026-06-01T00:00:00.000Z`.

Ageing buckets measure calendar time since creation or last update; they are not overdue/SLA determinations because this application has no SLA target configuration. Staff productivity attributes resolution cycles by `submittedBy`, distinguishes cycles from unique complaints, and reports rework as a workflow outcome. Its average complaint age at first proposal is only sampled where resolution timestamps exist; legacy assignment history can be absent, so missing timing samples are excluded rather than inferred.

`GET /api/admin/workload` is admin-only. Optional filters are active `departmentId`, `category`, `status`, and an inclusive UTC `from`/`to` creation cohort of at most 365 days. It returns current assigned/unassigned and per-status workload, active staff membership availability, department workload by current category mapping, ageing buckets, assignment/reassignment activity, and historical resolution-cycle contributions separately from current assignments. Staff with no current load but an active eligible membership are included. Workload imbalance is a review indicator against the median eligible active staff backlog, not a ranking. Assignment activity and department mappings use current records; the schema does not preserve historical department ownership.

## Notifications and complaint communication (M7)

Authenticated users can read their own persistent notifications using `GET /api/notifications?page=1&limit=20`; pages contain at most 50 rows and include an unread count. `GET /api/notifications/unread-count` returns the current visible count. Notification listing uses an aggregation that rechecks student ownership and current staff department/category scope, so notifications for newly inaccessible complaints are hidden. Mark one notification read with `PATCH /api/notifications/:id/read`, mark all read with `PATCH /api/notifications/read-all`, and dismiss one with `DELETE /api/notifications/:id`. Every read/update/delete query is constrained by the authenticated user ID, and individual changes recheck current complaint access. Notifications link only to complaint IDs; opening a complaint performs the usual complaint authorization check again.

Complaint notifications are generated for submission, acknowledgement/status changes, assignment/reassignment, resolution submission/decision, rework, administrator intervention, and new conversation messages. Recipients are limited to the submitter, current/former relevant assignees, active admins for operational events, and staff who retain active department/category access. Account notification preferences are honored. Notification event keys are unique per recipient, so retrying an event does not create duplicate entries. Existing notification rows without an event key remain readable; the idempotency index is partial and applies only to new string event keys. Backend startup checks existing notification event-key conflicts before creating the named unique partial index and notification read/list indexes. It refuses database readiness if duplicate `(user, eventKey)` strings exist; this check does not modify records.

Notification delivery uses persistent MongoDB records; the sidebar unread count and notification list poll once per minute, and open complaint conversations poll every 30 seconds. It does not use a real-time broker. A notification write failure is logged after the complaint/message action commits and does not incorrectly report that action as failed; because there is no transactional outbox in this milestone, an outage exactly during notification persistence can leave a notification missing even though the complaint action succeeded.

The public complaint conversation uses `GET /api/complaints/:id/messages?page=1&limit=30` and `POST /api/complaints/:id/messages` with `{ "body": "The room is available for inspection after 2 PM." }`. Message bodies are trimmed text from 1–4000 characters; extra fields are rejected. Student access is owner-only. Staff need current active department/category access to read and must be the current assignee to send. Admins may read and participate globally. Responses expose only sender name/role, text and timestamps. Public conversation messages are stored separately from any internal operational data, and no private notes/evidence keys are returned. Staff outside scope and students who do not own the complaint receive a not-found response.

## Explicit Atlas first-admin provisioning

The local-only `npm run seed:admin` command remains restricted to local development MongoDB. For the approved Atlas development target only, use the separate one-time script `scripts/provision-atlas-admin.js`. It reads `ADMIN_NAME`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, and `MONGODB_URI` from the backend environment, requires `NODE_ENV=development`, verifies the exact `cluster0.glsw1no.mongodb.net/campusfix` target, and requires both an explicit flag and typed target confirmation:

```powershell
node scripts/provision-atlas-admin.js --confirm-atlas-admin-create --confirm-target cluster0.glsw1no.mongodb.net/campusfix
```

The script refuses missing or invalid environment values, a different host/database, an existing target email, or any existing admin. Unlike normal backend startup, the provisioning command reads `MONGODB_URI` and all three `ADMIN_*` credentials only from `backend/.env`; inherited PowerShell values cannot redirect the database or mix stale identity/password values into the operation. `NODE_ENV` may come from the process environment, falling back to `backend/.env`, and must be `development`. Its target check uses the MongoDB driver parser used by `mongoose.connect`, so the effective database may come from the URI pathname or the driver's `dbName` option. It prints only the parsed hostname, URI database pathname, and effective database name as safe diagnostics; it never prints the URI, credentials, query parameters, or other secrets. It hashes with the authentication password helper and creates through the existing User model. Run this command only after reviewing the configured target and approving the one-time Atlas database write; this implementation does not run provisioning automatically.
