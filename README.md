# YMUTE HQ

Centralized internal company operating system for YMUTE — built with Next.js App Router, TypeScript, Tailwind CSS, Prisma, Neon PostgreSQL, and Auth.js v5.

---

## Key Capabilities

- **Founder Dashboard & Overview (`/`):** Real-time PostgreSQL metrics, Recharts status distribution, Attention Required queue (overdue, blocked, at-risk projects, pending approvals, open decisions), project progress bars, team workload, recent activity, and unsubmitted working-day daily report alerts.
- **Task Management (`/tasks`, `/my-tasks`, `/tasks/[taskId]`):**
  - All 7 views: All Tasks (TanStack Table v8), Kanban Board (`@dnd-kit`), My Tasks, Due Calendar, Overdue, In Review, Blocked.
  - Strict review & approval workflow (`Not Started → In Progress → In Review → Done`), server-enforced anti-self-approval for team members, Founder direct completion for Founder-assigned tasks, mandatory feedback on rejection, task dependency cycle prevention, delegated editors (`TaskEditor`), comments, deliverable links, authenticated file attachments, and chronological activity history.
- **Projects & Milestones (`/projects`, `/projects/[projectId]`):** Live task-calculated progress (`DONE / non-CANCELLED non-archived`), milestones CRUD, associated tasks, success criteria, notes, and audit history.
- **Daily Updates (`/daily-updates`):** Fast 2–3 minute working-day check-in with Draft/Submit, linked tasks, deliverable links, database-enforced uniqueness (`@@unique([userId, reportDate])`), history filters, and Founder submitted vs. missing report compliance tracker.
- **Blockers & Decisions (`/blockers`):** Unified register for Blockers, Risks, Dependencies, and formal company Decisions with owner/reporter tracking, impact levels, follow-up dates, resolution records, and audit logs.
- **Team & Workstreams (`/team`, `/team/[userId]`):** Real company directory, 72-hour single-use invite-only onboarding (`/invite/[token]`), role/status governance with instant session revocation (`tokenVersion`), and Workstream CRUD (seeded with the 6 YMUTE workstreams).
- **Notifications & Global Search:** In-app notification bell with unread count, idempotent overdue/upcoming deadline alerts, mark-read controls, and `Ctrl+K` live cross-entity PostgreSQL search.
- **Founder Reports & Analytics (`/reports`):** Founder-only analytics with `7d`, `30d`, `90d`, and custom date range filters covering completion trends, overdue counts, workload distribution, project progress, working-day daily report compliance, and blocker resolution time.
- **Resource Library (`/resources`):** Categorized company knowledge base (7 PRD categories) with external links, authenticated attachments, owners, and review dates.
- **Workspace Settings (`/settings`):** Configurable working days (default Mon–Fri), timezone (default `Asia/Kolkata`), date format (`DD MMM YYYY`), time format (12-hour), and daily report cutoff.

---

## Installation & Setup

### Prerequisites
- **Node.js 20+** (tested on Node `v22.16.0`)
- **Neon PostgreSQL** database (pooled + direct connection strings)

### 1. Install Dependencies
```bash
npm install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (never commit `.env` or `.env.local`):

```bash
cp .env.example .env
```

Required variables:

| Variable | Description |
|---|---|
| `DATABASE_URL` | Neon pooled PostgreSQL connection string (`-pooler` host, `sslmode=require`) |
| `DIRECT_URL` | Neon direct non-pooled connection string (used by Prisma migrations) |
| `AUTH_SECRET` | 32-byte random secret (`node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`) |
| `AUTH_URL` | Base URL (`http://localhost:3000` in dev, your HTTPS domain in production) |
| `AUTH_TRUST_HOST` | `true` for local/proxy deployments |
| `STORAGE_PROVIDER` | `"local"` (dev) or `"s3"` (production Cloudflare R2 / AWS S3 / Supabase Storage) |
| `LOCAL_STORAGE_DIR` | Local upload directory outside `public/` (default `./storage/uploads`) |
| `MAX_ATTACHMENT_SIZE_BYTES` | Maximum upload size in bytes (default `10485760` = 10 MB) |

Optional variables: `AUTH_GOOGLE_ID`, `AUTH_GOOGLE_SECRET`, and `S3_BUCKET`, `S3_REGION`, `S3_ENDPOINT`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` when `STORAGE_PROVIDER="s3"`.

### 3. Run Prisma Migrations & Baseline Seed
```bash
npx prisma generate
npx prisma migrate dev --name init
npm run db:seed
```

> **Seed Policy:** `prisma/seed.ts` seeds **only** the 6 initial YMUTE workstreams and default `WorkspaceSettings` (`Asia/Kolkata`, Mon–Fri, `DD MMM YYYY`, 12h). Zero fictional users, tasks, or projects are ever created.

### 4. Start Development Server & Create Founder Account
```bash
npm run dev
```

Visit `http://localhost:3000`. Because zero users exist initially, `/login` automatically redirects to `/setup`, where the Founder creates the primary administrator account. Once created, `/setup` permanently self-locks.

---

## Scripts & Testing

```bash
npm run typecheck          # Strict TypeScript check (tsc --noEmit)
npm run lint               # ESLint validation
npm test                   # Automated Vitest suite (RBAC, storage, progress, cycles, analytics, notifications)
npm run build              # Production Next.js build verification
npm run db:migrate:deploy  # Apply migrations in production
```

---

## Security Architecture

- **Three-Layer RBAC Enforcement:** Edge Middleware (`src/middleware.ts`), Server Components (`requirePageAuth` / `requireFounderPageAuth`), and every Server Action / API Route (`src/lib/permissions.ts`).
- **Immediate Session Revocation:** Every server request verifies live `accountStatus === "ACTIVE"` and `tokenVersion` against PostgreSQL.
- **Anti-Self-Approval:** Team Members are unconditionally blocked from marking their own tasks `DONE`, even if misconfigured as reviewer.
- **Attachment Security:** Files are stored outside `public/` under randomized UUID keys with MIME allowlist, size limit, path-traversal guards, `X-Content-Type-Options: nosniff`, and authenticated download routes (`/api/attachments/[id]`).
- **HTTP Hardening:** `next.config.ts` sets `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, and `Permissions-Policy`.

---

## Production Deployment (Vercel + Neon)

1. Provision a Neon PostgreSQL database and copy both the **Pooled** (`DATABASE_URL`) and **Direct** (`DIRECT_URL`) URLs into Vercel Environment Variables.
2. Set `AUTH_SECRET`, `AUTH_URL` (your production HTTPS domain), and `AUTH_TRUST_HOST=true`.
3. For file uploads in serverless production, install `@aws-sdk/client-s3`, wire the S3 client calls in `src/lib/storage/s3-storage.ts`, and configure `STORAGE_PROVIDER="s3"` with your R2/S3/Supabase Storage credentials.
4. Set Vercel Build Command to:
   ```bash
   npx prisma generate && npx prisma migrate deploy && npm run build
   ```
5. Run `npm run db:seed` once against production to initialize the 6 workstreams and default `WorkspaceSettings`, then open `/setup` to create the Founder account.

---

## Known Limitations

- **Rate Limiter Store:** `src/lib/rate-limit.ts` uses an in-memory sliding window suitable for single-instance/small-team deployments (1–5 members). Swap in Redis/Upstash if scaling across multiple serverless regions.
- **Production S3 Upload Driver:** `S3StorageProvider` defines the complete environment-driven interface boundary; install `@aws-sdk/client-s3` when transitioning from dev local storage to Cloudflare R2 / AWS S3 / Supabase Storage.
- **Email Delivery:** Member invitations generate secure 72-hour single-use links copied directly by the Founder; outbound SMTP/Resend email delivery can be added later without schema changes.
