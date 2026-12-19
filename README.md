# Blanket Run

**Turn donated winter gear into accurate, race-free deliveries on cold nights.**

Built for the **WeMakeDevs x AWS** hackathon (*Winter and the festive season*).

> Status: **Phase 0 — Initial scaffold & `/health` endpoint** (live URL will be added once deployed).

## The Problem
On cold winter nights, collection points receive blankets and jackets while nearby night shelters (*Rain Baseras*) urgently need specific quantities. When volunteers coordinate over chat groups, two people claim the same bundle—or a shelter updates its need mid-route—causing wasted trips and empty hands.

**Blanket Run** solves the hard part: **correctness under concurrency.** Claiming a bundle executes a single atomic DynamoDB `TransactWriteItems` across the bundle, shelter request, and claim record, with deterministic idempotency keys and automatic conflict handling when shelters change their minds.

## Scope & Auth Decision
To keep the 3-minute demo and mobile testing completely frictionless, **this MVP intentionally skips Amazon Cognito** and uses a simple role switcher (`Volunteer` / `Collection point` / `Shelter`) with a name stored in `localStorage`. Adding Cognito authentication is listed under "What I would build next".

## Architecture (Serverless AWS — `ap-south-1`)
- **API**: AWS API Gateway (HTTP API v2) → Python 3.12 AWS Lambda (`api`, powered by AWS Lambda Powertools)
- **Expiry Worker**: EventBridge rule (every 5 min) → Python 3.12 AWS Lambda (`expirer`) *(Phase 3)*
- **Data**: Amazon DynamoDB (`PAY_PER_REQUEST`): `Bundles`, `Requests`, `Claims` (+2 GSIs), `Events` (TTL) *(Phase 1)*
- **Notifications**: Amazon SNS topic for claim & review alerts *(Phase 3)*
- **Frontend**: React + Vite (mobile-first) hosted on S3 behind CloudFront with OAC *(Phase 4)*
- **Tagging**: Every resource tagged with `project=blanket-run`

## Repository Layout
```text
.
├── template.yaml          # AWS SAM infrastructure definition
├── samconfig.toml         # SAM deploy configuration (ap-south-1, no account IDs)
├── backend/
│   ├── api/               # Main HTTP API Lambda (Python 3.12 + Powertools)
│   ├── expirer/           # Scheduled claim expiry Lambda (Phase 3)
│   └── tests/             # pytest + moto unit tests
├── frontend/              # React + Vite mobile-first app (Phase 4)
├── scripts/               # seed.py & race_test.py (Phases 2–3)
├── docs/                  # architecture.md, DEMO_SCRIPT.md, WRITEUP.md
├── DECISIONS.md           # Architectural decision log
└── AI_TOOLS.md            # AI tools disclosure
```

## Quick Start (Phase 0)

### Prerequisites
- AWS CLI v2 configured with credentials (`ap-south-1`)
- AWS SAM CLI
- Python 3.12 (or Docker for `sam build --use-container`)
- Node.js 20+ (for frontend in Phase 4)

### Validate, Build & Deploy
```bash
sam validate --lint
sam build
sam deploy
```
*(First-time deploy can use `sam deploy --resolve-s3` — settings are preconfigured in `samconfig.toml`.)*

### Verify `/health`
```bash
curl -s <ApiUrl>/health | python3 -m json.tool
```

## Cost Notes
Designed to stay near zero under hackathon usage:
- DynamoDB `PAY_PER_REQUEST` (no provisioned capacity fees)
- API Gateway HTTP API v2 (significantly cheaper than REST API)
- Zero NAT gateways, zero always-on compute
- Short CloudWatch log retention (14 days)

## Teardown
To delete every AWS resource created by this project:
```bash
sam delete --stack-name blanket-run --region ap-south-1
```
*(Before deleting in Phase 4+, empty the frontend S3 bucket if CloudFormation reports it is non-empty.)*
