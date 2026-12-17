# SheetSetu — Offline-First Relief & Supply Coordination Mesh

**Built for WeMakeDevs × AWS Winter Hacks (Dec 17–20, 2026)**

SheetSetu is a fault-tolerant, offline-first disaster relief and supply coordination mesh engineered for snow, fog, landslide, and communication cut-off regions across India (supporting pan-India State/District inputs and pre-seeded with realistic Himalayan & Northeast winter emergencies in **Uttarakhand**, **Himachal Pradesh**, **Ladakh**, and **Arunachal Pradesh**).

---

## 1. Problem & Solution

### Problem
During severe Himalayan blizzards, dense fog, or landslide cut-offs, field volunteers lose reliable mobile backhaul while central relief hubs still need an accurate, deduplicated view of life-critical SOS needs:
1. **Silent Packet Loss & Retry Storms:** Naive mobile forms fail when offline or submit duplicate tickets when flaky 2G/3G links reconnect.
2. **Double-Dispatch Race Conditions:** Two relief hubs viewing the same emergency board can simultaneously dispatch helicopters or convoys to the same sector while another village receives nothing.
3. **Unprioritized Triage:** Chronological queues bury sub-zero medical crises behind lower-urgency supply logs.
4. **Dropped Escalations:** Critical incidents remain unclaimed when regional staging hubs are overwhelmed or unreachable.

### Solution
SheetSetu pairs an **Offline-First Volunteer PWA** (`IndexedDB` + `localStorage` fallback + Web Crypto `SHA-256` keys) with an **event-driven AWS Serverless backend**:
- **Zero-Loss Offline Buffering:** SOS payloads are hashed client-side using `crypto.subtle.digest('SHA-256', ...)` and stored durably in `IndexedDB`. On reconnection, an exponential-backoff sync engine drains pending requests safely.
- **Exactly-Once Ingestion Semantics:** `ingestRequest` executes a DynamoDB conditional put (`ConditionExpression: "attribute_not_exists(idempotencyKey)"`) before buffering into Amazon SQS (`SheetSetuSyncQueue`). Replays return `200 OK` with `DUPLICATE_IGNORED`.
- **Dynamic Triage Priority Scoring:**
  ```text
  score = (category === 'Medical' ? 40 : 0)
        + urgencyWeight(Critical=3, High=2, Medium=1) * 25
        + strandedCount * 2
        + Math.max(0, (10 - tempC) * 4)
  ```
- **Atomic Single-Winner Hub Claiming:** `claimRequest` enforces `ConditionExpression: "#s = :open"`. Under simultaneous hub contention, exactly one hub receives `200 OK — CLAIMED` while concurrent hubs receive `409 Conflict — Double Dispatch Prevented`.
- **Automated 10-Minute Escalation SLA:** AWS Step Functions orchestrates `ValidateAndScore -> AssignNearestHub -> WaitForAck (600s) -> CheckAckStatus`, publishing unacknowledged emergencies to Amazon SNS (`SheetSetuEscalations`).

---

## 2. System Architecture

```mermaid
flowchart LR
    PWA["Volunteer PWA (React + IndexedDB + Web Crypto SHA-256)"] -->|"HTTPS POST /requests (Exp. Backoff Sync)"| APIGW["Amazon API Gateway (HTTP API + CORS)"]
    HUB["Command Center & Hub Dashboard"] -->|"POST /requests/{id}/claim & GET /requests"| APIGW

    APIGW --> INGEST["Lambda: ingestRequest"]
    APIGW --> CLAIM["Lambda: claimRequest"]
    APIGW --> QUERY["Lambda: getRequests / getAudit"]

    INGEST -->|"PutItem (attribute_not_exists(idempotencyKey))"| DDB["Amazon DynamoDB (SheetSetuRequests, PAY_PER_REQUEST + TTL)"]
    INGEST -->|"202 Accepted: Enqueue Payload"| SQS["Amazon SQS (SheetSetuSyncQueue)"]
    SQS -->|"maxReceiveCount: 3 exceeded"| DLQ["Amazon SQS Dead Letter Queue (SheetSetuDLQ)"]

    SQS -->|"Batch Trigger + ReportBatchItemFailures"| PROC["Lambda: processQueue"]
    PROC -->|"Update status=OPEN & priorityScore"| DDB
    PROC -->|"StartExecution"| SFN["AWS Step Functions (SheetSetuDispatchWorkflow)"]

    CLAIM -->|"UpdateItem Condition: #s = :open"| DDB

    subgraph StepFunctionsWorkflow["Step Functions Dispatch Workflow (dispatch.asl.json)"]
        V["ValidateAndScore"] --> A["AssignNearestHub"]
        A --> W["WaitForAck (600s / 10m)"]
        W --> F["FetchAckStatus (DynamoDB GetItem)"]
        F --> C{"CheckAckStatus (#s == CLAIMED?)"}
        C -->|"Yes (Claimed)"| DONE["Complete (Succeed)"]
        C -->|"No (Unclaimed)"| ESC["EscalateViaSNS"]
    end

    SFN --> V
    ESC -->|"Publish Alert"| SNS["Amazon SNS (SheetSetuEscalations)"]
```

---

## 3. Engineering Trade-offs

### Why DynamoDB Conditional Writes over RDBMS Locks?
- **Predictable Single-Digit Millisecond Concurrency:** Replacing `SELECT ... FOR UPDATE` transactions with DynamoDB single-item conditional mutations (`attribute_not_exists(idempotencyKey)` and `#s = :open`) eliminates connection-pool saturation during sudden disaster traffic spikes in serverless Lambda bursts.
- **Zero-Idle Cost & Native TTL:** `PAY_PER_REQUEST` billing scales down to zero between emergencies, and DynamoDB TTL automatically expires stale incidents after 30 days without cron-based table vacuuming.
- **Trade-off:** Cross-partition multi-item analytics require `Scan` or GSI projections; for regional relief queues (<100k active incidents), in-memory priority sorting in `getRequests` keeps schema design simple and fast.

### Why Client-Side SHA-256 + SQS + DLQ?
- **True End-to-End Idempotency:** Generating the SHA-256 digest in the browser before the first network attempt means browser crashes, offline queue retries, exponential backoff loops, and manual replays all carry the exact same `idempotencyKey`.
- **Decoupled Ingestion & Poison-Pill Isolation:** Writing the idempotency lock first and buffering downstream scoring + Step Functions invocation in SQS keeps `POST /requests` latency low (`202 Accepted`) while protecting the workflow engine from burst overload. Messages failing 3 consumer attempts (`maxReceiveCount: 3`) are isolated in `SheetSetuDLQ` rather than blocking healthy SOS traffic.

---

## 4. Monorepo Structure

```text
sheetsetu/
├── backend/
│   ├── src/
│   │   ├── handlers/
│   │   │   ├── ingestRequest.ts    # SHA-256 lock + DynamoDB PutItem + SQS enqueue
│   │   │   ├── processQueue.ts     # SQS batch consumer + scoring + Step Functions start
│   │   │   ├── claimRequest.ts     # Atomic DynamoDB UpdateItem (#s = :open) -> 200 / 409
│   │   │   ├── getRequests.ts      # Sorted requests, auto-seeding, audit logs & KPIs
│   │   │   ├── getAudit.ts         # Real-time telemetry feed endpoint
│   │   │   ├── getHealth.ts        # Service health endpoint
│   │   │   └── workflowWorker.ts   # Step Functions ValidateAndScore / AssignNearestHub
│   │   ├── lib/
│   │   │   ├── types.ts            # Shared domain contracts
│   │   │   ├── scoring.ts          # Priority scoring, SHA-256 canonicalization, validation
│   │   │   ├── seedData.ts         # 5 pan-India winter cut-off seeds
│   │   │   ├── awsClients.ts       # AWS SDK v3 singletons & CORS helper
│   │   │   └── auditStore.ts       # DynamoDB audit telemetry store
│   │   └── local/
│   │       └── server.ts           # Express mirror on :4000 with identical lock/SQS logic
│   ├── step-functions/
│   │   └── dispatch.asl.json       # Amazon States Language state machine definition
│   ├── template.yaml               # Free-tier friendly AWS SAM template
│   ├── package.json
│   └── tsconfig.json
├── frontend/
│   ├── public/
│   │   ├── manifest.webmanifest    # Installable PWA manifest
│   │   ├── sw.js                   # Offline app-shell service worker
│   │   └── icon.svg
│   ├── src/
│   │   ├── components/             # Header, KpiStrip, SosRequestForm, LocalQueuePanel,
│   │   │                           # CommandCenterDashboard, TelemetryPanel, DemoControlsDrawer
│   │   ├── lib/
│   │   │   ├── crypto.ts           # Web Crypto SHA-256 key generation
│   │   │   ├── storage.ts          # IndexedDB + localStorage fallback durable queue
│   │   │   ├── scoring.ts          # Pan-India states, presets, live score preview
│   │   │   └── api.ts              # Typed REST client for Express mirror or AWS API Gateway
│   │   ├── types/relief.ts
│   │   ├── App.tsx                 # Offline/Online simulator + exponential backoff sync engine
│   │   └── main.tsx
│   ├── .env.example
│   ├── package.json
│   └── vite.config.ts
├── .gitignore
└── README.md
```

---

## 5. Pre-Seeded Winter Cut-Off Scenarios

On startup (both the local Express mirror and freshly deployed DynamoDB stack), SheetSetu initializes 5 winter emergencies across Northern & Northeastern India:
1. **Leh, Ladakh (`Fuel`, `Critical`, 22 stranded, `-16°C`)** — Score: `223`
2. **Munsiyari, Uttarakhand (`Medical`, `Critical`, 14 stranded, `-8°C`)** — Score: `215`
3. **Joshimath, Uttarakhand (`Blankets`, `High`, 35 stranded, `-3°C`)** — Score: `172`
4. **Tawang, Arunachal Pradesh (`Medical`, `High`, 9 stranded, `-5°C`)** — Score: `168`
5. **Manali, Himachal Pradesh (`Ration`, `Medium`, 18 stranded, `-2°C`)** — Score: `109`

---

## 6. Local Run Guide

> **Note:** The live demo runs on the local Express mirror (`http://localhost:4000`), while `backend/template.yaml` and `backend/step-functions/dispatch.asl.json` (`dispatch.asl.json`) define the AWS serverless IaC (since `sam` CLI is not installed locally).

### Prerequisites
- Node.js 20+ (tested on Node v24) & npm

### 1. Start the Local Express Mirror (`http://localhost:4000`)
```bash
cd backend
npm install
npm run build
npm run dev
```

### 2. Start the Offline-First Volunteer PWA (`http://localhost:5173`)
```bash
cd frontend
npm install
npm run dev
```

### Interactive Judge Walkthrough
1. **Offline-First & Auto-Sync:** Toggle **Network: ONLINE → OFFLINE** in the header, submit an SOS request, and inspect the **Durable Local Queue** (`QUEUED_OFFLINE`). Toggle back **ONLINE** to watch exponential-backoff auto-sync transition through `SYNCING → QUEUED_SQS → OPEN`.
2. **Idempotency Replay:** Click **Replay Last Request** to resend the exact stored payload and SHA-256 `idempotencyKey`, confirming `200 OK — DUPLICATE_IGNORED` and incrementing **Duplicate Requests Blocked**.
3. **Race-Condition Simulator:** Click **Simulate 2 Hubs Claiming Simultaneously** (`Promise.all` for `Hub-Alpha` and `Hub-Beta`) to watch DynamoDB conditional lock yield one `200 OK — CLAIMED` and one `409 Conflict — Double Dispatch Prevented`.
4. **Demo Controls Drawer:** Open **Demo Controls** to test the **Step Functions 10m Ack Timeout → SNS Escalation** and **SQS → DLQ Redrive (maxReceiveCount: 3)** flows.

---

## 7. AWS SAM Deploy Guide

### Prerequisites
- AWS CLI configured with credentials
- AWS SAM CLI installed

```bash
cd backend
npm install
npm run build
sam build
sam deploy --guided
```

After deployment completes, copy the `ApiEndpoint` CloudFormation output into `frontend/.env`:
```env
VITE_API_URL=https://<your-api-id>.execute-api.<region>.amazonaws.com
```
Then build the frontend static bundle:
```bash
cd frontend
npm run build
```

---

## 8. AI Tools Disclosure

In compliance with **WeMakeDevs × AWS Winter Hacks** rules:
- **Antigravity** (agentic coding assistant) powered by **Gemini** was used to scaffold the monorepo, draft TypeScript AWS Lambda handlers, AWS SAM template, Step Functions ASL definition, React PWA UI components, and technical documentation. All generated code, build outputs, and runtime behaviors were verified locally via TypeScript compilation, Vite production bundling, and end-to-end API testing.
