# Loopviz Starter - Architecture Overview

## System Design

```
┌─────────────────────────────────────────────────────────────────┐
│                        Your Application                          │
│                   (Instrumented with OpenTelemetry)             │
└─────────────────┬───────────────────────────────────────────────┘
                  │
                  │ OTLP HTTP/gRPC
                  │ (port 4318, 4317)
                  ▼
        ┌─────────────────────┐
        │  OTel Collector     │
        │  (loopviz-collector)│
        └──────┬──────────────┘
               │
        ┌──────┴─────────┐
        │                │
        ▼                ▼
    ┌────────────┐  ┌──────────────────────────────┐
    │   Tempo    │  │  Langfuse v4                 │
    │  (storage) │  │  (ingestion, remote logs)    │
    └────┬───────┘  └──────────────────────────────┘
         │
         ▼
    ┌──────────────┐
    │   Grafana    │
    │  (explore)   │
    └──────────────┘
```

## Component Architecture

### 1. Docker Network: `loopviz`

All services run on a custom Docker bridge network:
- **Purpose:** Isolate from other Docker networks, enable DNS resolution
- **Services:** Collector, Tempo, Grafana
- **External Connection:** Langfuse (via shared network connection)
- **Host Access:** Only through published ports (4318, 3200, 3001)

### 2. OpenTelemetry Collector

**Role:** Bridge between application and backends

**Receivers (Input)**
```yaml
otlp:
  protocols:
    http:   # :4318
    grpc:   # :4317
```

**Processors (Middle)**
- `memory_limiter`: Prevent OOM (512 MB limit)
- `batch`: Batch spans for efficiency (1024 max, 10s timeout)
- `resource_detection`: Auto-detect environment attributes

**Exporters (Output)**
- **Tempo**: Local trace storage (gRPC :4317)
- **Langfuse**: Remote ingestion (HTTP `/api/public/otel/v1/traces`)

**Configuration Flow**
```
OTLP Input 
  → Memory Limit Check
  → Batch Processing
  → Resource Detection
  → Split to: Tempo + Langfuse
```

**Environment Variables Passed**
- `LANGFUSE_BASE_URL`: Langfuse endpoint
- `LANGFUSE_PROJECT_ID`: Project credentials
- `LANGFUSE_SECRET_KEY`: Authentication

### 3. Grafana Tempo

**Role:** Persistent local trace storage

**Features**
- File-based backend (`/var/tempo/traces`, `/var/tempo/wal`)
- Automatic index compression
- RESTful query API (:3200)
- Integrates with Grafana for visualization

**Data Persistence**
- Volumes: `tempo-data` (persists across restarts)
- WAL (Write-Ahead Log) for durability
- Automatic compaction of old blocks

### 4. Grafana

**Role:** Trace visualization and exploration

**Setup**
- Admin user: `admin` (password from `GRAFANA_ADMIN_PASSWORD`)
- Data source: Tempo (auto-provisioned at `:3200`)
- Explore UI for trace search and navigation

**Volume Persistence**
- `grafana-data`: Stores dashboards, users, settings

### 5. Langfuse v4 (External)

**Role:** Remote trace ingestion and analysis

**Integration**
- Collector exports to: `http://langfuse-web:3000/api/public/otel/v1/traces`
- Authentication: Bearer `{project_id}:{secret_key}`
- Runs independently (not managed by loopviz Compose)

**Network Setup**
- Must be on `loopviz` network with alias `langfuse-web`
- DNS resolution: Collector can reach by hostname

---

## Data Flow

### Trace Export Path

```
1. Application
   │ OpenTelemetry SDK creates spans
   │ (e.g., gen_ai.operation.name = "chat")
   │
2. OTLP Exporter
   │ Client: HTTP POST to http://collector:4318/v1/traces
   │ Format: Protobuf (default)
   │
3. Collector Receiver
   │ Accepts on 0.0.0.0:4318
   │ Decodes Protobuf
   │
4. Processor Chain
   │ a) Memory limit check
   │ b) Batch accumulation (up to 1024 spans, 10s timeout)
   │ c) Auto-detect resource attributes
   │
5. Export Split
   │
   ├─→ Tempo Exporter
   │   │ gRPC to tempo:4317
   │   │ Format: Protobuf
   │   │ → Tempo stores in local filesystem
   │   │
   │   └─→ Tempo Query API
   │       │ Available at http://tempo:3200
   │       │ Grafana queries from here
   │
   └─→ Langfuse Exporter
       │ HTTP POST to langfuse-web:3000/api/public/otel/v1/traces
       │ Format: Protobuf (compressed: gzip)
       │ Auth: Bearer {project_id}:{secret_key}
       │
       └─→ Langfuse Ingestion Pipeline
           │ Validation, normalization
           │ Stored in Langfuse databases
           │ Available in Langfuse UI for analysis
```

### Query Path (Grafana)

```
1. User opens Grafana
   │ http://localhost:3001
   │
2. Data Source Configuration
   │ Grafana → Tempo (http://tempo:3200)
   │
3. User enters Trace ID
   │ In Explore > Tempo
   │
4. Tempo Query
   │ GET /api/traces/{traceId}
   │ Tempo searches local filesystem
   │
5. Response
   │ Returned as trace JSON
   │ Grafana renders timeline, spans, attributes
```

---

## Span Processing Pipeline

### Input Format (Normalized Spans)

Incoming spans from OTel SDK:

```json
{
  "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
  "spanId": "00f067aa0ba902b7",
  "parentSpanId": null,
  "startTimeUnixNano": "1704067200000000000",
  "endTimeUnixNano": "1704067201000000000",
  "attributes": {
    "gen_ai.operation.name": "chat",
    "gen_ai.model.name": "gpt-4"
  }
}
```

### Transformation: Span-to-Graph

**Algorithm Steps:**

1. **Filter Operations**
   - Select only spans where `gen_ai.operation.name` ∈ {chat, execute_tool}

2. **Aggregate Identical Operations**
   - Key: `{operation}:{model/tool_name}`
   - Per node: count, total duration, avg duration, attributes

3. **Build Temporal Edges**
   - For adjacent operations i, i+1:
     - If `op[i].end ≤ op[i+1].start` (non-overlapping)
     - AND no other span overlaps the boundary
     - Create edge with label `temporal-heuristic`

4. **Preserve Timeline**
   - Chronological list of all operations
   - Individual span IDs, parent IDs, timestamps
   - Original attributes

**Output: Operation Graph**

```json
{
  "traceId": "...",
  "nodes": [
    {
      "id": "operation:name",
      "operation": "chat",
      "name": "gpt-4",
      "count": 2,
      "totalDuration": "1900000000",
      "averageDuration": "950000000"
    }
  ],
  "edges": [
    {
      "from": "chat:gpt-4",
      "to": "execute_tool:web_search",
      "label": "temporal-heuristic",
      "gap": "100000000"
    }
  ],
  "timeline": [
    {
      "spanId": "...",
      "operation": "chat",
      "startTimeUnixNano": "...",
      "attributes": { ... }
    }
  ]
}
```

---

## Profile & Configuration Management

### Profile Schema (JSON Schema 2020-12)

**Hierarchy:**

```
Profile (top level)
├── version: 1
├── id: "local-demo"
├── source
│   ├── adapter: "native-otlp"
│   ├── sdk: "custom"
│   ├── harness: "custom"
│   └── agent: "demo"
├── export
│   ├── endpoint: "http://127.0.0.1:4318"
│   ├── protocol: "http/protobuf"
│   ├── serviceName: "demo-agent"
│   └── credentialRef: "env:OTEL_SECRET"
├── capture
│   ├── content: "none"
│   ├── attributes: false
│   └── events: false
└── sampling
    ├── probability: 1
    └── sampler: "always_on"
```

### Launcher Workflow

```
1. Load Profile
   │ Retrieve from registry/file
   │
2. Validate Schema
   │ JSON Schema validation
   │
3. Check Compatibility
   │ Adapter × SDK × Capabilities
   │
4. Resolve Credentials
   │ env:*, vault:*, etc.
   │
5. Validate Endpoint
   │ URL format, scheme, network policy
   │
6. Translate to Environment
   │ Profile → OTEL_* environment variables
   │
7. Execute Child
   │ Spawn process with inherited stdio
   │ Signal propagation
   │ Exit status pass-through
```

---

## OpenTelemetry Semantic Conventions

### GenAI Operation Spans

**Chat Operation**
```
span.attributes:
  gen_ai.operation.name: "chat"
  gen_ai.model.name: "gpt-4"
  gen_ai.request.model: "gpt-4"
  gen_ai.user.id: "user-123"
  gen_ai.usage.input_tokens: 150
  gen_ai.usage.output_tokens: 42
  http.status_code: 200
```

**Tool Execution**
```
span.attributes:
  gen_ai.operation.name: "execute_tool"
  gen_ai.request.model: "web_search"
  tool.name: "web_search"
  tool.status: "success"
```

### Resource Attributes

Automatically detected and added by Collector:

```
resource.attributes:
  service.name: "demo-agent"
  service.version: "1.0.0"
  host.name: "my-machine"
  os.type: "linux"
  process.pid: 12345
```

---

## Security Architecture

### Current (Local Dev)

```
Application → Collector (plain HTTP) → Tempo (plain gRPC)
           ↘ Collector → Langfuse (plain HTTP + Bearer token in header)
           
No encryption, no mutual TLS, unauthenticated receivers
```

### Production (Design)

```
Application → TLS Collector (mTLS) → Tempo (mTLS) → Persistent Storage
           ↘ Collector → Langfuse (OAuth2/Token-based, TLS)
           
+ Credential management (Vault, sealed secrets)
+ Attribute allowlisting/redaction
+ Multi-tenancy (tenant isolation in Collector)
+ RBAC at all layers
+ Audit logging and monitoring
```

---

## Scaling Considerations

### Single-Trace Focus

This starter optimizes for **small traces** (< 100 spans):
- Span-to-graph transformer: O(n²) complexity
- Tempo: File-based storage (suitable for local dev)
- Grafana: Single-node visualization
- No distributed tracing infrastructure

### Production Scaling

Would require:
- Distributed Collector fleet
- High-performance trace backend (Jaeger, Datadog, New Relic, etc.)
- Distributed span storage
- Sampling strategies
- Metrics export (not in starter)
- Load balancing and auto-scaling
- Multi-tenancy support
- Schema registry for attribute validation

---

## Extension Points

### 1. Adding New Adapters

Implement adapter in launcher:
1. Create SDK configuration translator
2. Register in `CapabilityCatalog`
3. Add version compatibility matrix
4. Test with real SDK

### 2. Adding New Backends

Extend Collector config:
1. Add exporter in `collector-config.yml`
2. Configure authentication/credentials
3. Test batch processing and delivery
4. Monitor performance

### 3. Custom Span Processing

Modify Collector pipeline:
1. Add processors (filtering, attribute modification)
2. Create custom processors if needed
3. Update processor chain order
4. Test on representative traces

### 4. Integrating a Registry

Launcher enhancement:
1. Implement profile retrieval from remote
2. Add authentication to registry
3. Implement profile caching and versioning
4. Add profile rollout/revocation

---

## Troubleshooting Guide

### Common Issues & Resolutions

**1. Collector Startup Fails**
```
Issue: Container exits immediately
Check:
  - docker compose logs collector
  - LANGFUSE_PROJECT_ID and SECRET_KEY set?
  - collector-config.yml valid YAML?
  - Langfuse web on loopviz network?
```

**2. Traces Not Reaching Grafana**
```
Issue: Traces appear in Langfuse but not Grafana
Check:
  - docker compose logs collector (exporter errors?)
  - docker compose logs tempo (storage errors?)
  - Tempo storage permissions
  - Tempo query endpoint accessible
```

**3. Langfuse Ingestion Failing**
```
Issue: 403/401 errors in collector logs
Check:
  - Project ID and secret key correct?
  - Langfuse base URL reachable?
  - Bearer token format: "Bearer projectid:secret"
  - Langfuse ingestion enabled?
```

**4. Memory/Performance Issues**
```
Issue: Collector OOM or slow
Check:
  - Batch size (1024 default)
  - Memory limit (512 MB default)
  - Process sampling enabled?
  - Trace volume reasonable?
```

---

## References

- OpenTelemetry: https://opentelemetry.io/
- Collector Docs: https://opentelemetry.io/docs/collector/
- Tempo: https://grafana.com/docs/tempo/
- Langfuse: https://langfuse.com/
- GenAI Conventions: https://github.com/open-telemetry/semantic-conventions-genai
- JSON Schema: https://json-schema.org/
