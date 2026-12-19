# Blanket Run — 3-Minute Demo Video Script

**Total length: 3:00 max.** Keep the browser zoomed comfortably on mobile width (or phone mirrored) alongside a terminal tab ready for the AWS Console tour.

---

### 0:00 – 0:20 | The Problem (20s)
- **Visual**: Open **Blanket Run** Live Board on screen (deep navy winter UI).
- **Say**: *"On cold Delhi nights, donated blankets sit at one collection point while night shelters—Rain Baseras—run short across town. When volunteers coordinate over chat groups, two people claim the same bundle, or a shelter changes its request mid-route. Blanket Run keeps stock accurate under real concurrency using AWS."*

### 0:20 – 0:50 | Seed & Ranked Matching (30s)
- **Visual**: Tap **Demo** tab → **Seed Demo Data** → switch to **Board** tab (show stats + 4 Delhi NCR collection points + 3 shelters + activity feed).
- **Visual**: Switch to **Volunteer** tab, select **Kashmere Gate Rain Basera** (15 blankets needed). Point at the top ranked match with `"Why: Fits within remaining 15 • km away"`.
- **Say**: *"Here are realistic Delhi NCR collection points and shelters. Volunteers see ranked matches—item match first, closest fit without exceeding the need, then haversine distance, then oldest bundle."*

### 0:50 – 1:25 | Claim & Rival Collision (35s)
- **Visual**: Tap **Claim** on the top match → green **"Claimed!"** banner appears.
- **Visual**: Tap **Demo** → **Simulate Rival Volunteer** → then try claiming the same bundle / point out how RivalBot took it and the UI auto-suggests the **Next Best Match**.
- **Say**: *"Every claim is one atomic DynamoDB `TransactWriteItems` across the bundle, the request, and the claim record—with a deterministic SHA-256 idempotency key so retries never duplicate."*

### 1:25 – 1:50 | 10-Way Race Test (25s)
- **Visual**: On **Demo** tab, tap **Run 10-Way Race Test**. Show the live grid lighting up: **1 green `WIN 201`** and **9 amber `409 ALREADY_CLAIMED`**.
- **Say**: *"Ten simultaneous volunteers click Claim on the exact same bundle at the same instant. DynamoDB guarantees exactly one winner and rejects all nine competing requests cleanly—zero double-claims, zero over-allocation."*

### 1:50 – 2:25 | Shelter Changes Its Mind (35s)
- **Visual**: On **Demo** tab, tap **Trigger Shelter Change**.
- **Visual**: Tap **Open Volunteer Tab →** to show the **red `NEEDS_REVIEW` banner**. Tap **Acknowledge (Bonus Drop)** (or Release).
- **Say**: *"When a shelter lowers its need mid-route, Blanket Run marks the request `CHANGED`, flags just the most recent active claims as `NEEDS_REVIEW`, logs an Event, and publishes to SNS. The volunteer can acknowledge it as a bonus drop or release the bundle back to `AVAILABLE` in one transaction."*

### 2:25 – 2:50 | AWS Console Tour (25s)
- **Visual**: Quick 5-second cuts through `ap-south-1`:
  1. **Lambda** (`blanket-run-api` + `blanket-run-expirer`)
  2. **API Gateway** HTTP API routes
  3. **DynamoDB** tables (`Bundles`, `Requests`, `Claims` with 2 GSIs, `Events` with TTL)
  4. **EventBridge** 5-minute expiry rule
  5. **SNS** topic (`blanket-run-alerts`)
  6. **CloudFront + private S3** distribution with OAC

### 2:50 – 3:00 | Impact & What’s Next (10s)
- **Say**: *"Everything runs serverless on near-zero AWS cost with one-command `sam delete` teardown. Next we'd add Amazon Cognito, SMS/WhatsApp alerts, and a live Leaflet map. Thanks for watching!"*
