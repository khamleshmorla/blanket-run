# Blanket Run

**Turn donated winter gear into accurate, race-free deliveries on cold nights.**

Built for the **WeMakeDevs x AWS** hackathon (*Winter and the festive season*).

## Live Demo
- **App (S3 Static Website)**: [http://blanket-run-frontendbucket-ersiobaibaje.s3-website.ap-south-1.amazonaws.com](http://blanket-run-frontendbucket-ersiobaibaje.s3-website.ap-south-1.amazonaws.com)
- **API (`ap-south-1`)**: `https://2xhyij6lxg.execute-api.ap-south-1.amazonaws.com/prod`
- **Health check**: `GET /health`

> *Hosting note (DECISIONS.md D-014)*: CloudFront + OAC was written first in `template.yaml`, then switched to S3 static website hosting because this new AWS account hit a CloudFront verification gate. Once verified by AWS Support, CloudFront + OAC can be re-enabled in a single commit.

## The Problem
On cold winter nights, collection points receive blankets and jackets while nearby night shelters (*Rain Baseras*) urgently need specific quantities. When volunteers coordinate over chat groups, two people claim the same bundle—or a shelter updates its need mid-route—causing wasted trips and empty hands.

**Blanket Run** solves the hard part: **correctness under concurrency.**
- **Atomic Claiming**: Every claim runs one DynamoDB `TransactWriteItems` across `Bundles` (`status = AVAILABLE`), `Requests` (`qty_allocated` check + `OPEN`/`PARTIAL` + matching `item_type`), and `Claims` (`attribute_not_exists(claim_id)`).
- **Idempotency**: `claim_id` is a deterministic SHA-256 hash of `idempotency_key`; retried requests return the original claim instead of duplicating.
- **Request-Edit Conflict Flow**: Lowering `qty_needed` or changing `item_type` sets the request to `CHANGED`, flags just enough of the *most recent* `ACTIVE` claims as `NEEDS_REVIEW`, logs an Event, and publishes to SNS.
- **Auto-Expiry**: An EventBridge-scheduled Lambda releases `ACTIVE` claims older than 120 minutes every 5 minutes using the same transactional release.

## Proven Under Concurrency (Live Production Run)
```text
$ python3 scripts/race_test.py https://2xhyij6lxg.execute-api.ap-south-1.amazonaws.com/prod --workers 10
Created bundle=bnd_c122a8724ff9 (qty=5) and request=req_b515adda013a (qty_needed=10)
Firing 10 simultaneous POST /claims requests...

  Volunteer-01: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-02: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-03: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-04: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-05: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-06: HTTP 201 -> CLAIMED
  Volunteer-07: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-08: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-09: HTTP 409 -> ALREADY_CLAIMED
  Volunteer-10: HTTP 409 -> ALREADY_CLAIMED

Summary:
  Total fired     : 10
  Winners (201)   : 1
  ALREADY_CLAIMED : 9
  Other           : 0

PASS: Exactly 1 winner and all competing claims cleanly rejected.
```

## Architecture (Serverless AWS — `ap-south-1`)
See full Mermaid diagrams in [docs/architecture.md](docs/architecture.md).
- **API**: API Gateway HTTP API v2 → Python 3.12 (`arm64`) Lambda (`api`) using **AWS Lambda Powertools** (`APIGatewayHttpResolver`, `Logger`, `Tracer`) + Pydantic v2
- **Expirer**: EventBridge rule (`rate(5 minutes)`) → Python 3.12 (`arm64`) Lambda (`expirer`)
- **Data**: DynamoDB `PAY_PER_REQUEST`: `Bundles`, `Requests`, `Claims` (`request_id-index`, `volunteer_name-index` GSIs), `Events` (14-day TTL)
- **Notifications**: Amazon SNS (`blanket-run-alerts`, optional `AlertEmail` parameter)
- **Frontend**: Mobile-first React + Vite (5 tabs: **Board**, **Volunteer**, **Stock**, **Shelter**, **Demo**) hosted on S3 static website hosting with 3-second polling
- **Security & Tagging**: Least-privilege per-table SAM IAM policies; every resource tagged `project=blanket-run`

## Scope & Auth Decision
To keep the 3-minute demo and mobile testing frictionless, **this MVP intentionally omits Amazon Cognito** and uses a simple role switcher (`Volunteer` / `Collection point` / `Shelter`) with a name stored in `localStorage`.

## Repository Layout
```text
.
├── template.yaml              # AWS SAM infrastructure definition
├── samconfig.toml             # SAM deploy config (ap-south-1, no account IDs)
├── backend/
│   ├── api/                   # Main HTTP API Lambda + transactions + matching
│   ├── expirer/               # Scheduled 5-min claim expiry Lambda
│   └── tests/                 # pytest + moto unit tests (15/15 passing)
├── frontend/                  # Mobile-first React + Vite app
├── scripts/
│   ├── seed.py                # Seed Delhi NCR demo data
│   ├── race_test.py           # 10-way concurrent claim verifier
│   └── deploy_frontend.sh     # One-command build & S3 sync
├── docs/
│   ├── architecture.md        # Mermaid architecture & transaction sequence
│   ├── DEMO_SCRIPT.md         # Second-by-second 3-minute video script
│   └── WRITEUP.md             # Hackathon submission writeup
├── DECISIONS.md               # Architectural decision log (D-001 to D-014)
└── AI_TOOLS.md                # AI tools disclosure
```

## Run Locally & Deploy
```bash
# Unit tests (pytest + moto)
python3.12 -m venv .venv
.venv/bin/pip install -r backend/tests/requirements.txt
.venv/bin/pytest -v

# Validate, build, and deploy backend
sam validate --lint
sam build
sam deploy --parameter-overrides FrontendOrigin=<YourFrontendUrl>

# Deploy frontend (one command)
./scripts/deploy_frontend.sh

# Seed Delhi NCR data & prove race safety
python3 scripts/seed.py <ApiUrl>
python3 scripts/race_test.py <ApiUrl> --workers 10
```

## Cost Notes
- DynamoDB `PAY_PER_REQUEST` (zero idle cost)
- API Gateway HTTP API v2 (far cheaper than REST API)
- Lambda `arm64` (Graviton2) with zero always-on compute and zero NAT gateways
- CloudWatch log retention capped at 14 days

## Teardown
Empty the frontend S3 bucket, then delete the SAM stack:
```bash
aws s3 rm s3://<FrontendBucketName> --recursive --region ap-south-1
sam delete --stack-name blanket-run --region ap-south-1
```

## What I Would Build Next
- **CloudFront + OAC HTTPS** once AWS finishes account verification
- **Amazon Cognito** authentication for verified shelters and volunteer coordinators
- **Interactive Leaflet map** plotting collection points, shelters, and live pickup routes
- **SMS / WhatsApp notifications** (Amazon Pinpoint / SNS SMS) when a claim is flagged `NEEDS_REVIEW`
- **Multi-city support** with regional partitions and coordinator analytics

## Documentation & Submission Assets
- [Architecture & Mermaid diagrams](docs/architecture.md)
- [3-minute Demo Script](docs/DEMO_SCRIPT.md)
- [Hackathon Writeup](docs/WRITEUP.md)
- [Decisions Log](DECISIONS.md)
- [AI Tools Disclosure](AI_TOOLS.md)
