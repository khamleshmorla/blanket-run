# Blanket Run — Submission Writeup

## The Problem
Every winter night, community drives collect blankets and jackets across a city while nearby night shelters (*Rain Baseras*) urgently need specific quantities. Coordination usually happens in fast-moving chat groups—creating two expensive failure modes:
1. **Double-claims**: two volunteers race to pick up the exact same bundle, wasting a cold-night trip.
2. **Stale allocations**: a shelter lowers or changes its need mid-route, leaving volunteers carrying items no longer needed.

## Who It Is For
- **Volunteers** on a cold night who need a fast, mobile-first view of *what to grab, why it's the best match, and whether it's still theirs*.
- **Collection point coordinators** logging donated stock in under 10 seconds.
- **Shelter managers** posting and adjusting requests in real time without causing chaos.

## How It Is Built
- **Backend**: Python 3.12 (`arm64`) AWS Lambda behind API Gateway HTTP API v2 using **AWS Lambda Powertools** (`APIGatewayHttpResolver`, `Logger`, `Tracer`) and Pydantic v2 validation. A second scheduled Lambda (`expirer`) runs every 5 minutes via **EventBridge** to release stale claims older than 120 minutes.
- **Data**: Four `PAY_PER_REQUEST` **Amazon DynamoDB** tables (`Bundles`, `Requests`, `Claims` with `request_id-index` and `volunteer_name-index` GSIs, and `Events` with TTL).
- **Notifications**: **Amazon SNS** topic (`blanket-run-alerts`) publishing JSON alerts on `BUNDLE_CLAIMED` and `NEEDS_REVIEW` (with optional email subscription via SAM parameter).
- **Frontend**: Mobile-first **React + Vite** app with bottom-tab navigation, winter palette (deep navy, ice blue, warm amber), 3-second live polling, and an interactive **Demo** tab. Hosted on a private **Amazon S3** bucket behind **Amazon CloudFront** with Origin Access Control (OAC).
- **Infrastructure**: Defined completely in `template.yaml` (AWS SAM) in `ap-south-1`, tagged `project=blanket-run`, with least-privilege per-table IAM policies.

## What Is Hard — and How We Solved It
**Correctness under concurrency** is the centerpiece of Blanket Run:
1. **Atomic Claims (`TransactWriteItems`)**: Claiming executes a single three-item DynamoDB transaction verifying (a) the bundle is `AVAILABLE`, (b) the request is `OPEN`/`PARTIAL`, matches `item_type`, and won't over-allocate (`qty_allocated = :expected AND qty_allocated <= qty_needed - qty`), and (c) `attribute_not_exists(claim_id)`. Per-item `CancellationReasons` map cleanly to `ALREADY_CLAIMED` (409), `OVER_ALLOCATION` (409), and `REQUEST_CLOSED` (409).
2. **Idempotency**: `claim_id` is a deterministic SHA-256 hash of `idempotency_key`. Retrying a claim returns the original record—never a duplicate.
3. **Request-Edit Conflict Handling**: Lowering `qty_needed` or changing `item_type` sets the request to `CHANGED`, flags *only the most recent* `ACTIVE` claims needed to cover the excess as `NEEDS_REVIEW`, emits an `Event`, and publishes to SNS. Volunteers see a red banner to **Acknowledge** (bonus drop) or transactionally **Release** the bundle.
4. **Proven in Production**: Both `scripts/race_test.py` and the in-app Demo tab fire 10 simultaneous claims against the live API and consistently return **1 `201 CLAIMED` winner and 9 `409 ALREADY_CLAIMED` rejections**.

## Scope & Auth Honesty
For frictionless hackathon judging and mobile demos, this MVP uses a client-side role switcher stored in `localStorage` instead of Amazon Cognito. Production hardening (Cognito, SMS/WhatsApp alerts, Leaflet map) is documented in the README.

## AI Tools Used
Built with AI pair-programming assistance (**Claude / Gemini in Antigravity**) for scaffolding, SAM templates, transaction logic, tests, React UI, and documentation. All builds, unit tests, deployments, and live concurrency race tests were executed and verified in this repository. See `AI_TOOLS.md`.
