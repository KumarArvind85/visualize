# Loopviz Starter - Complete Implementation

A local-development OpenTelemetry tracing infrastructure starter with **Langfuse v4**, **Grafana**, and **Tempo**. This is not a universal instrumentation product—it focuses on trace collection, storage, and visualization for local development.

## 📦 What's Included

### ✅ Implemented
- ✓ Local Docker Compose stack (Collector, Tempo, Grafana)
- ✓ OpenTelemetry Collector with Langfuse v4 integration
- ✓ Span-to-graph transformer (traces → operation graphs)
- ✓ Profile schema (JSON Schema 2020-12)
- ✓ Launcher reference implementation
- ✓ Smoke test for OTLP validation
- ✓ Unit tests (10+ test cases)
- ✓ Example profiles and sample traces
- ✓ Comprehensive documentation

### ❌ Not Implemented (Design Only)
- Admin UI (future)
- Profile registry (design only; local profiles supported)
- Automatic instrumentation (intentional)
- Metrics export (traces only)
- Distributed deployment

## 🚀 Quick Start (5 Minutes)

### Prerequisites
```powershell
# Check versions
node --version        # Requires 18+
docker --version      # Docker Desktop with Compose
docker compose version
```

### Setup
```powershell
# 1. Create Docker network
docker network create loopviz
$web = docker compose ps -q langfuse-web  # from Langfuse directory
docker network connect --alias langfuse-web loopviz $web

# 2. Set environment variables
$env:LANGFUSE_PROJECT_ID = 'your-project-id'
$env:LANGFUSE_SECRET_KEY = 'your-secret-key'
$env:GRAFANA_ADMIN_PASSWORD = 'choose-strong-password'

# 3. Start stack
docker compose up -d
npm install
npm run smoke

# 4. View traces
# Grafana: http://localhost:3001 (admin / password)
# Langfuse: Search for trace ID in your project UI
```

## 📚 Documentation

| File | Purpose |
|------|---------|
| **[QUICK_START.md](./QUICK_START.md)** | 5-minute setup guide with troubleshooting |
| **[README.md](./README.md)** | Complete usage guide and configuration reference |
| **[IMPLEMENTATION.md](./IMPLEMENTATION.md)** | Detailed component architecture and design |
| **[ARCHITECTURE.md](./ARCHITECTURE.md)** | System design, data flow, and extension points |

## 🏗️ Architecture

```
Your Application (OTel instrumented)
        │ OTLP HTTP (port 4318)
        ▼
OpenTelemetry Collector
   ├─→ Tempo (trace storage, port 3200)
   │       └─→ Grafana (visualization, port 3001)
   └─→ Langfuse v4 (remote ingestion)
```

**Components:**
- **Collector** (otel/opentelemetry-collector): OTLP receiver, batch processor, dual export
- **Tempo** (grafana/tempo): File-based trace storage, RESTful query API
- **Grafana** (grafana/grafana): Trace exploration with Tempo data source

## 🔄 Span-to-Graph Transformer

Converts normalized spans into operation graphs:

```bash
node span-to-graph.mjs sample-spans.json
```

**Features:**
- Filters GenAI operations (`chat`, `execute_tool`)
- Aggregates identical operation/name pairs
- Builds temporal-heuristic edges (non-causal)
- Preserves individual span timeline
- O(n²) complexity (suitable for small traces)

**Input:** Normalized spans from one trace
```json
{
  "traceId": "...",
  "spanId": "...",
  "startTimeUnixNano": "1704067200000000000",
  "endTimeUnixNano": "1704067201000000000",
  "attributes": {
    "gen_ai.operation.name": "chat",
    "gen_ai.model.name": "gpt-4"
  }
}
```

**Output:** Operation graph
```json
{
  "traceId": "...",
  "nodes": [...],
  "edges": [...],
  "timeline": [...]
}
```

## 📋 Profile Schema

JSON Schema 2020-12 specification for instrumentation configuration:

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

**Validation:**
- Schema compliance (JSON Schema)
- Adapter/SDK compatibility
- Endpoint accessibility
- Credential resolution

## 🧪 Testing

```bash
# Smoke test (OTLP export validation)
npm run smoke

# Unit tests (transformer logic)
npm test

# Transform sample data
npm run transform
```

## 🚀 Launcher (Reference Implementation)

```bash
node launcher.mjs --profile local-demo --dry-run -- python my-agent.py
```

**Workflow:**
1. Load profile from local file or registry
2. Validate against schema
3. Check adapter/SDK compatibility
4. Resolve credentials
5. Validate export endpoint
6. Translate to environment variables
7. Optionally spawn child process

## 📁 Project Structure

```
visualize/
├── docker-compose.yml              # Main orchestration
├── collector-config.yml            # Collector config
├── tempo-config.yml                # Tempo config
├── grafana-datasource.yml          # Data source
├── grafana-dashboard.yml           # Dashboard provisioning
│
├── profile.schema.json             # Schema specification
├── launcher.mjs                    # Launcher implementation
├── profiles/                       # Example profiles
│   ├── local-demo.json
│   └── production-agent.json
│
├── span-to-graph.mjs               # Transformer
├── span-to-graph.test.mjs          # Transformer tests
├── sample-spans.json               # Sample trace
│
├── smoke.mjs                       # Smoke test
├── smoke.test.mjs                  # Test validation
│
├── package.json                    # Dependencies
├── .env.example                    # Env template
├── .gitignore                      # Git ignore
│
└── Documentation/
    ├── README.md                   # Full guide
    ├── QUICK_START.md              # 5-min setup
    ├── IMPLEMENTATION.md           # Components
    └── ARCHITECTURE.md             # Design
```

## 🔐 Security

**Current (Local Dev Only):**
- Unauthenticated OTLP receivers on loopback
- Plaintext HTTP within Docker networks
- No attribute filtering

**Production Checklist:**
- [ ] Authenticated OTLP endpoints (mTLS/OAuth2)
- [ ] TLS everywhere
- [ ] Secrets management (Vault, sealed secrets)
- [ ] Attribute allowlisting/redaction
- [ ] Multi-tenancy support
- [ ] Access controls and audit logging
- [ ] Rate limiting and quotas
- [ ] Monitoring and alerting

## 🛠️ Commands Reference

```bash
# Start stack
docker compose up -d

# View status
docker compose ps

# View logs
docker compose logs -f collector

# Stop stack (keep Langfuse running)
docker compose down

# Install dependencies
npm install

# Run smoke test
npm run smoke

# Run unit tests
npm test

# Transform spans
npm run transform

# Launcher dry-run
node launcher.mjs --profile local-demo --dry-run -- echo test
```

## 🔍 Troubleshooting

**Traces not appearing:**
```bash
# Check collector logs
docker compose logs collector

# Verify Langfuse connection
docker compose logs collector | grep -E "langfuse|export"

# Check environment variables
docker compose config | grep LANGFUSE
```

**Collector fails to start:**
```bash
# Verify configuration
docker compose logs collector

# Check LANGFUSE_PROJECT_ID and SECRET_KEY set
env | grep LANGFUSE
```

**Port conflicts:**
```bash
# Find process using port 4318
netstat -ano | Select-String ":4318"

# Or override in docker-compose.yml
```

## 📖 References

- [OpenTelemetry Docs](https://opentelemetry.io/docs/)
- [OTel Collector](https://opentelemetry.io/docs/collector/)
- [Grafana Tempo](https://grafana.com/docs/tempo/)
- [Langfuse OTLP](https://langfuse.com/integrations/native/opentelemetry)
- [GenAI Semantic Conventions](https://github.com/open-telemetry/semantic-conventions-genai)
- [JSON Schema 2020-12](https://json-schema.org/)

## 💡 Next Steps

1. **Immediate:** Follow [QUICK_START.md](./QUICK_START.md)
2. **Learning:** Read [README.md](./README.md) for detailed guide
3. **Deep Dive:** Study [ARCHITECTURE.md](./ARCHITECTURE.md) for system design
4. **Extension:** See [IMPLEMENTATION.md](./IMPLEMENTATION.md) for component details
5. **Integration:** Instrument your application with OpenTelemetry SDK
6. **Production:** Implement security features from "Production Checklist"

## 📝 License

This starter is provided as a reference implementation for local development.

---

**Ready to start?** Begin with [QUICK_START.md](./QUICK_START.md)
