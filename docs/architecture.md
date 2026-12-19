# Blanket Run — Architecture

## Overview
Blanket Run is a 100% serverless AWS application deployed in **`ap-south-1` (Mumbai)** with every resource tagged **`project=blanket-run`**.

```mermaid
flowchart LR
    U["Volunteer / Collection Point / Shelter (Mobile Browser)"]
    CF["Amazon CloudFront (HTTPS + OAC)"]
    S3["Amazon S3 (Private Frontend Bucket)"]
    APIGW["API Gateway HTTP API v2"]
    API["AWS Lambda: api (Python 3.12 arm64 + Powertools)"]
    EXP["AWS Lambda: expirer (Python 3.12 arm64)"]
    EB["Amazon EventBridge (rate: 5 minutes)"]
    DDB_B[("DynamoDB: Bundles")]
    DDB_R[("DynamoDB: Requests")]
    DDB_C[("DynamoDB: Claims + 2 GSIs")]
    DDB_E[("DynamoDB: Events (TTL)")]
    SNS["Amazon SNS: Alerts Topic"]

    U --> CF --> S3
    U -->|"JSON / 3s poll"| APIGW --> API
    API --> DDB_B
    API --> DDB_R
    API --> DDB_C
    API --> DDB_E
    API -->|"BUNDLE_CLAIMED / NEEDS_REVIEW"| SNS
    EB -->|"Every 5 min"| EXP
    EXP --> DDB_B
    EXP --> DDB_R
    EXP --> DDB_C
    EXP --> DDB_E
```

## Core Correctness Flow (Atomic `TransactWriteItems`)

```mermaid
sequenceDiagram
    participant V1 as Volunteer A
    participant V2 as Volunteer B
    participant API as Lambda (api)
    participant DDB as DynamoDB

    par Simultaneous claim attempts
        V1->>API: POST /claims (bundle X, req Y, key A)
        V2->>API: POST /claims (bundle X, req Y, key B)
    end
    API->>DDB: TransactWriteItems (Bundle=AVAILABLE, Req fits, Claim not exists)
    API->>DDB: TransactWriteItems (Bundle=AVAILABLE, Req fits, Claim not exists)
    DDB-->>API: Commit OK (Volunteer A)
    DDB-->>API: TransactionCanceledException [ConditionalCheckFailed] (Volunteer B)
    API-->>V1: HTTP 201 CLAIMED
    API-->>V2: HTTP 409 ALREADY_CLAIMED + next best match
```

## AWS Services Used
| Service | Purpose | Cost / Free-Tier Profile |
| --- | --- | --- |
| **API Gateway HTTP API v2** | Public HTTPS API with strict CORS (`FrontendOrigin` + localhost) | Pay-per-request, far cheaper than REST API |
| **AWS Lambda (`api`)** | Python 3.12 (`arm64`) with Powertools (`APIGatewayHttpResolver`, `Logger`, `Tracer`) | Pay-per-ms, Graviton2 savings |
| **AWS Lambda (`expirer`)** | Scheduled claim expiry worker (releases `ACTIVE` claims > 120 min) | Runs every 5 min, negligible ms |
| **Amazon EventBridge** | Triggers `expirer` every 5 minutes | Free tier friendly |
| **Amazon DynamoDB** | 4 `PAY_PER_REQUEST` tables (`Bundles`, `Requests`, `Claims`, `Events`) + 2 GSIs + TTL | Zero idle cost |
| **Amazon SNS** | Publishes alerts on `BUNDLE_CLAIMED` and `NEEDS_REVIEW` (optional email subscription) | Pay-per-publish |
| **Amazon S3 + CloudFront (OAC)** | Private bucket hosting React + Vite SPA served over HTTPS | Near zero for hackathon traffic |
| **CloudWatch Logs & X-Ray** | Structured JSON logs (14-day retention) & active tracing | Bounded storage |

## Least-Privilege IAM
- Each Lambda receives per-table SAM `DynamoDBCrudPolicy` statements (no wildcard `*` DynamoDB permissions).
- `ApiFunction` receives `SNSPublishMessagePolicy` scoped solely to `BlanketRunAlertsTopic`.
- `FrontendBucket` blocks all public access; only CloudFront's service principal with matching `SourceArn` can read objects via Origin Access Control (OAC).
