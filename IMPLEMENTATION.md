# Loopviz Starter - Implementation Guide

## Project Structure

```
visualize/
├── docker-compose.yml              # Main orchestration file
├── collector-config.yml            # OpenTelemetry Collector configuration
├── tempo-config.yml                # Tempo trace storage configuration
├── grafana-datasource.yml          # Grafana Tempo data source
├── grafana-dashboard.yml           # Grafana dashboard provisioning
├── package.json                    # Node.js dependencies and scripts
├── profile.schema.json             # Instrumentation profile schema (JSON Schema 2020-12)
├── sample-spans.json               # Example normalized spans for testing
├── smoke.mjs                       # Smoke test: validates OTLP trace export
├── smoke.test.mjs                  # Smoke test suite
├── span-to-graph.mjs               # Span-to-graph transformer (main logic)
├── span-to-graph.test.mjs          # Transformer test suite
├── .env.example                    # Environment variables template
├── .gitignore                      # Git ignore rules
└── README.md                       # Setup and usage documentation
```

## Component Details

### 1. Docker Compose Stack (`docker-compose.yml`)

Three services orchestrated on a shared `loopviz` Docker network:

#### OpenTelemetry Collector
- **Image:** `otel/opentelemetry-collector:0.88.0`
- **Receivers:** OTLP HTTP (port 4318) and gRPC (port 4317)
- **Processors:** 
  - `memory_limiter`: 512 MB limit with 128 MB spike allowance
  - `batch`: 1024 span batches, 10s timeout
  - `resource_detection`: Detect environment and system resources
- **Exporters:**
  - Tempo (gRPC): Internal trace storage
  - Langfuse (HTTP): Remote trace ingestion with project credentials
- **Environment:** Langfuse project ID and secret key passed at runtime

#### Tempo (Trace Storage)
- **Image:** `grafana/tempo:2.3.0`
- **Storage:** Local file-based (`/var/tempo/traces` and `/var/tempo/wal`)
- **Port 3200:** HTTP API for querying traces
- **Port 4317:** gRPC receiver (optional backup)

#### Grafana (Visualization)
- **Image:** `grafana/grafana:10.2.0`
- **Port 3001:** Web interface
- **Admin User:** `admin` (password from `GRAFANA_ADMIN_PASSWORD` env var)
- **Data Source:** Tempo (auto-provisioned)
- **Dashboard:** Provisioning configured (placeholder)

### 2. Collector Configuration (`collector-config.yml`)

YAML configuration for the OTel Collector:

```yaml
receivers:
  otlp:
    protocols:
      http: 0.0.0.0:4318
      grpc: 0.0.0.0:4317
processors:
  batch: 1024 spans, 10s timeout
  memory_limiter: 512 MB
  resource_detection: Automatic
exporters:
  otlp: → Tempo (internal)
  otlphttp: → Langfuse (via HTTP with auth headers)
```

**Key Features:**
- Langfuse OTLP integration: `POST /api/public/otel/v1/traces`
- Authorization: Bearer token (`project_id:secret_key`)
- Compression: gzip for efficiency

### 3. Profile Schema (`profile.schema.json`)

JSON Schema v2020-12 defining the instrumentation profile contract:

**Top-level properties:**
- `version` (integer): Schema version (1)
- `id` (string): Unique profile identifier (kebab-case)
- `source` (object): Instrumentation source
  - `adapter`: Type of instrumentation (native-otlp, opentelemetry, langchain, etc.)
  - `sdk`: SDK identifier (from capability catalog)
  - `harness`: Runtime/harness identifier
  - `agent`: Agent/application name
- `export` (object): Export endpoint configuration
  - `endpoint`: OTLP endpoint URL (HTTP or HTTPS)
  - `protocol`: Export protocol (http/protobuf, http/json, grpc)
  - `serviceName`: OpenTelemetry service name
  - `credentialRef`: Reference to credentials (not embedded)
- `capture` (object): Content capture level
  - `content`: none | metadata-only | redacted | full
  - `attributes`: Boolean capture flag
  - `events`: Boolean capture flag
- `sampling` (object): Sampling configuration
  - `probability`: 0.0 to 1.0
  - `sampler`: always_on | always_off | traceidratio | parentbased

**Example profile:**
```json
{
  "version": 1,
  "id": "local-demo",
  "source": {
    "adapter": "native-otlp",
    "sdk": "custom",
    "harness": "custom",
    "agent": "demo"
  },
  "export": {
    "endpoint": "http://127.0.0.1:4318",
    "protocol": "http/protobuf",
    "serviceName": "demo-agent"
  },
  "capture": { "content": "none" },
  "sampling": { "probability": 1 }
}
```

### 4. Smoke Test (`smoke.mjs`)

Node.js script that:
1. Creates an OTel tracer provider
2. Configures OTLP HTTP exporter to local Collector (port 4318)
3. Creates a sample span with GenAI semantic conventions
4. Sends the trace and prints the trace ID
5. Verifies Collector acceptance (not backend delivery)

**Usage:**
```bash
npm run smoke
```

**Output:**
```
Starting smoke test with trace ID: 4bf92f3577b34da6a3ce929d0e0e4736
✓ Smoke test passed: trace accepted by collector
✓ Trace ID: 4bf92f3577b34da6a3ce929d0e0e4736
✓ Check Grafana at http://localhost:3001 and search for trace 4bf92f3577b34da6a3ce929d0e0e4736
```

### 5. Span-to-Graph Transformer (`span-to-graph.mjs`)

Converts normalized, flat spans from a single trace into an operation graph.

**Algorithm:**

1. **Node Creation:**
   - Filter spans where `gen_ai.operation.name` ∈ {`chat`, `execute_tool`}
   - Aggregate by operation type and model/tool name
   - Compute count, total duration, average duration

2. **Edge Creation (Temporal Heuristic):**
   - For each pair of adjacent operation spans:
     - Check if span2.start ≥ span1.end (non-overlapping)
     - Verify no other span overlaps the boundary
     - If valid, create edge with label "temporal-heuristic"
   - Gap = span2.start - span1.end

3. **Timeline Preservation:**
   - Keep all operation spans in chronological order
   - Preserve individual span IDs, parent IDs, and timestamps
   - Include original attributes

**Input format (normalized spans):**
```json
[
  {
    "traceId": "...",
    "spanId": "...",
    "parentSpanId": null,
    "startTimeUnixNano": "1704067200000000000",
    "endTimeUnixNano": "1704067201000000000",
    "attributes": {
      "gen_ai.operation.name": "chat",
      "gen_ai.model.name": "gpt-4"
    }
  }
]
```

**Output format (operation graph):**
```json
{
  "traceId": "...",
  "nodes": [
    {
      "id": "operation:name",
      "operation": "chat",
      "name": "gpt-4",
      "count": 1,
      "totalDuration": "1000000000",
      "averageDuration": "1000000000",
      "attributes": { ... }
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
      "parentSpanId": null,
      "operation": "chat",
      "name": "gpt-4",
      "startTimeUnixNano": "1704067200000000000",
      "endTimeUnixNano": "1704067201000000000",
      "attributes": { ... }
    }
  ]
}
```

**Limitations (by design):**
- Cannot infer retries, handoffs, or verifier outcomes
- Cannot detect missing events or partial traces
- Temporal heuristic is not causal
- Clock skew and async work can invalidate ordering
- O(n²) complexity; intended for small traces (< 100 spans)

**Usage:**
```bash
node span-to-graph.mjs sample-spans.json
```

### 6. Sample Spans (`sample-spans.json`)

Example trace with 3 GenAI operations demonstrating the transformer:

```json
[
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
  },
  {
    "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
    "spanId": "00f067aa0ba902b8",
    "parentSpanId": "00f067aa0ba902b7",
    "startTimeUnixNano": "1704067201100000000",
    "endTimeUnixNano": "1704067202000000000",
    "attributes": {
      "gen_ai.operation.name": "execute_tool",
      "gen_ai.request.model": "web_search"
    }
  },
  {
    "traceId": "4bf92f3577b34da6a3ce929d0e0e4736",
    "spanId": "00f067aa0ba902b9",
    "parentSpanId": "00f067aa0ba902b7",
    "startTimeUnixNano": "1704067202100000000",
    "endTimeUnixNano": "1704067203000000000",
    "attributes": {
      "gen_ai.operation.name": "chat",
      "gen_ai.model.name": "gpt-4"
    }
  }
]
```

**Result:** 1 aggregated "chat:gpt-4" node, 1 "execute_tool:web_search" node, and 2 temporal-heuristic edges.

## Setup Instructions

### 1. Prerequisites

```powershell
# Check Node.js version (requires 18+)
node --version

# Check Docker Desktop
docker --version
docker compose version
```

### 2. Create Docker Network

```powershell
# Create network once
docker network create loopviz

# Connect running Langfuse web container
$web = docker compose ps -q langfuse-web  # from Langfuse directory
docker network connect --alias langfuse-web loopviz $web
```

### 3. Configure Environment

```powershell
# From visualize directory
$env:LANGFUSE_PROJECT_ID = '<your-project-id>'
$env:LANGFUSE_SECRET_KEY = '<your-secret-key>'
$env:GRAFANA_ADMIN_PASSWORD = '<secure-password>'
```

### 4. Start Stack

```powershell
docker compose up -d
docker compose ps
```

### 5. Install Dependencies and Test

```powershell
npm install
npm run smoke
```

### 6. Verify Traces

- Grafana: http://localhost:3001 → Explore > Tempo
- Langfuse: Search for trace ID in your project

## Testing

```bash
# Transformer unit tests
npm test

# Smoke test only
npm run smoke

# Transform sample spans
npm run transform
```

## Notes on Design

### Why Not Auto-Instrumentation?

This starter does not provide automatic instrumentation because:
- Different SDKs have different injection mechanisms
- Environment variables alone don't guarantee instrumentation
- Closed agents, hidden loops, and tool calls without context propagation remain invisible
- Explicit adapter setup validates that instrumentation is actually working

### Why Temporal Heuristic Edges?

The span-to-graph transformer uses temporal heuristics (not causal edges) because:
- True causality requires explicit context propagation
- Spans may overlap asynchronously
- Clock skew can invalidate strict ordering
- Heuristics are transparent about their limitations
- More sophisticated inference requires backend-specific metadata

### Why Not Include Admin UI?

The admin UI is a future addition because:
- Profile management requires authentication, versioning, and audit trails
- Registry integration depends on deployment architecture
- Launcher requires OS-specific credential handling
- Each component has distinct security/operational requirements

## Security Considerations

**Current Implementation (Local Dev Only):**
- Unauthenticated OTLP receivers on loopback
- Plaintext HTTP within Docker networks
- No attribute redaction or filtering
- Credentials in environment variables

**Production Checklist:**
- [ ] Authenticated OTLP endpoints (mTLS or token-based)
- [ ] TLS everywhere (not just external)
- [ ] Tenant isolation and multi-tenancy
- [ ] Secrets management (vault, sealed secrets)
- [ ] Attribute allowlisting/redaction at ingestion
- [ ] Retention policies and quotas
- [ ] Access controls and audit logging
- [ ] Rate limiting and DOS protection
- [ ] Monitoring and alerting on the pipeline itself

## References

- [OpenTelemetry Specification](https://opentelemetry.io/docs/specs/otel/)
- [OpenTelemetry GenAI Semantic Conventions](https://github.com/open-telemetry/semantic-conventions-genai)
- [Langfuse OTLP Integration](https://langfuse.com/integrations/native/opentelemetry)
- [Grafana Tempo Setup](https://grafana.com/docs/tempo/latest/set-up-for-tracing/)
- [OTel Collector Documentation](https://opentelemetry.io/docs/collector/)
- [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-core.html)
