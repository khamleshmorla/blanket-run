# Architecture & Design Decisions

All decisive choices made during the build of **Blanket Run** are recorded here.

## D-001: AWS Region — `ap-south-1` (Mumbai)
- **Choice**: Deploy all AWS resources in `ap-south-1`.
- **Reason**: Lowest latency for mobile demo users in India, aligns with the city dataset, and keeps all services in a single region to simplify teardown.

## D-002: Demo City — Delhi NCR
- **Choice**: Seed realistic coordinates for 4 collection points and 3 night shelters (*Rain Baseras*) across Delhi NCR (Connaught Place, Hauz Khas, Lajpat Nagar, Karol Bagh → Kashmere Gate, Sarai Kale Khan, Anand Vihar).
- **Reason**: Strong winter cold-wave authenticity matching the WeMakeDevs x AWS Winter & Festive Season theme.

## D-003: Auth Strategy — Role Switcher (No Cognito for MVP)
- **Choice**: Use a client-side role switcher (`Volunteer`, `Collection point`, `Shelter`) with a display name stored in `localStorage`.
- **Reason**: Zero login friction for a 3-minute hackathon demo and strangers trying the live URL. Cognito user pools are explicitly deferred to "What I would build next".

## D-004: Static Frontend Hosting — S3 + CloudFront (OAC)
- **Choice**: Private S3 bucket fronted by CloudFront using Origin Access Control (OAC), both provisioned in `template.yaml`.
- **Fallback rule**: If OAC causes more than 20 minutes of deployment trouble, fall back to S3 static website hosting and log the update here.

## D-005: Single API Lambda with Powertools for Python
- **Choice**: Python 3.12 Lambda (`api`) behind API Gateway HTTP API v2 using `aws-lambda-powertools` (`APIGatewayHttpResolver`, `Logger`, `Tracer`).
- **Reason**: Minimal cold starts, structured JSON logs, built-in X-Ray tracing support, clean routing without extra framework bloat.

## D-006: DynamoDB Schema — 4 On-Demand Tables + 2 GSIs
- **Choice**: `PAY_PER_REQUEST` tables: `Bundles`, `Requests`, `Claims`, `Events` (with TTL on `ttl`). `Claims` has GSIs `request_id-index` and `volunteer_name-index`.
- **Reason**: Near-zero idle cost, native support for `TransactWriteItems`, fast lookups for My Claims and Request Review flows.

## D-007: Concurrency & Idempotency
- **Choice**:
  - Claiming executes one `TransactWriteItems` across Bundle (`status = AVAILABLE`), Request (`qty_allocated + :qty <= qty_needed AND status IN (OPEN, PARTIAL) AND item_type = :type`), and Claim (`attribute_not_exists(claim_id)`).
  - `claim_id` is a deterministic SHA-256 hex prefix derived from `idempotency_key` so retries return the original claim without creating duplicates.
- **Reason**: Guarantees zero double-claims and zero over-allocation even under concurrent bursts.

## D-008: Live Board Updates — 3-Second Polling
- **Choice**: Frontend polls the HTTP API every 3 seconds rather than maintaining WebSockets.
- **Reason**: Simpler architecture, predictable near-zero cost, automatic recovery on flaky mobile networks.

## D-009: Resource Tagging & Least Privilege
- **Choice**: Tag every taggable resource with `project=blanket-run`. Use per-table SAM IAM policy templates (no wildcard admin permissions).

## D-010: Cost Discipline
- **Choice**: On-demand DynamoDB, HTTP API v2, EventBridge schedule (5 min), SNS topic, S3 + CloudFront, zero NAT gateways, zero always-on compute.

## D-011: Local vs Lambda Python Runtime
- **Choice**: Target `python3.12` on AWS Lambda. Keep backend code strictly Python 3.12-compatible (no 3.13-only syntax). Use `sam build --use-container` (Docker) or local `python@3.12` when building deployment packages.
- **Reason**: Local machine currently has Python 3.13.5 and Docker available; Lambda runtime must stay `python3.12`.

## D-012: Demo Seed Endpoint Protection
- **Choice**: `POST /demo/seed` checks `DEMO_MODE` environment variable (default `"true"` via SAM parameter `DemoMode`) and optional `SeedToken` header when configured.
- **Reason**: Makes the live hackathon demo effortless while allowing operators to lock down or disable seeding in production.

## D-013: Lambda Architecture — `arm64` (Graviton2)
- **Choice**: Run Lambda functions on `arm64` (Graviton2) in `ap-south-1`.
- **Reason**: Lower cost per millisecond, faster cold starts for Python workloads, and matches Apple Silicon local builds.

## D-014: Frontend Hosting Fallback — S3 Static Website Hosting
- **Choice**: Fall back from CloudFront + OAC to **S3 static website hosting** (`IndexDocument: index.html`, `ErrorDocument: index.html`, read-only bucket policy for `s3:GetObject`).
- **Reason**: Deploying `AWS::CloudFront::Distribution` failed on this new AWS account with `AccessDenied: Your account must be verified before you can add new CloudFront resources`. Following the D-004 fallback rule, we switched to S3 static website hosting so the live URL works immediately; once AWS Support verifies the account, CloudFront + OAC can be re-enabled in one commit.

## D-015: Re-Enabled CloudFront + OAC HTTPS
- **Choice**: Upgraded frontend hosting back to private **S3 + Amazon CloudFront (Origin Access Control, `sigv4`, `redirect-to-https`)**.
- **Reason**: AWS Support verified the account for CloudFront access, enabling HTTPS everywhere so the live URL works seamlessly on all mobile browsers (Chrome/Safari/in-app) and keeps the S3 bucket completely private.



