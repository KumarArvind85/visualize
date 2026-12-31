# Loopviz Starter - Quick Start Guide

## ⚡ 5-Minute Setup

### Prerequisites
- **Docker Desktop** (with Compose)
- **Node.js 18+**
- **Langfuse v4** running (see [official docs](https://langfuse.com/self-hosting/deployment/docker-compose))

### Step 1: Create Docker Network
```powershell
docker network create loopviz
$web = docker compose ps -q langfuse-web  # from Langfuse directory
docker network connect --alias langfuse-web loopviz $web
```

### Step 2: Set Environment Variables
```powershell
# From the visualize directory
$env:LANGFUSE_PROJECT_ID = 'your-project-id'
$env:LANGFUSE_SECRET_KEY = 'your-secret-key'
$env:GRAFANA_ADMIN_PASSWORD = 'choose-a-strong-password'
```

### Step 3: Start the Stack
```powershell
docker compose up -d
docker compose ps  # verify all services running
```

### Step 4: Run Smoke Test
```powershell
npm install
npm run smoke
```

### Step 5: View Your Trace
- **Grafana:** http://localhost:3001 (admin / your password)
  - Navigate to: Explore > Tempo > Search by trace ID
- **Langfuse:** Open your Langfuse UI, search for the same trace ID

---

## 📁 Project Structure Overview

| File | Purpose |
|------|---------|
| `docker-compose.yml` | Orchestrates Collector, Tempo, Grafana |
| `collector-config.yml` | OTLP receiver → Tempo + Langfuse exporter |
| `profile.schema.json` | Instrumentation profile specification (design) |
| `span-to-graph.mjs` | Transforms spans into operation graphs |
| `smoke.mjs` | Validates OTLP trace export |
| `sample-spans.json` | Example trace with GenAI operations |
| `profiles/` | Example instrumentation profiles |

---

## 🎯 Key Components

### 1. Local Stack (Docker)

**Collector** (Port 4318)
- Receives OTLP HTTP traces from your application
- Exports to Tempo (storage) and Langfuse (ingestion)

**Tempo** (Port 3200)
- Stores traces locally for Grafana exploration
- RESTful query API

**Grafana** (Port 3001)
- Visualization and trace exploration
- Tempo data source pre-configured

### 2. Span-to-Graph Transformer

Converts a trace into an operation graph:

```bash
node span-to-graph.mjs sample-spans.json
```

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

**Output:** Operation graph with nodes, edges, timeline
- Aggregates identical operations
- Creates temporal-heuristic edges
- Preserves span-level details in timeline

### 3. Profile Schema

Defines instrumentation configuration contract:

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

### 4. Launcher (Reference Implementation)

Design-only reference for the proposed launcher interface:

```bash
node launcher.mjs --profile local-demo --dry-run -- python my-agent.py
```

**What it does:**
1. Loads and validates profile against schema
2. Checks adapter/SDK compatibility
3. Resolves credential references
4. Validates export endpoint
5. Translates profile to environment variables
6. Optionally spawns child process with instrumentation

---

## 🧪 Testing

### Run Smoke Test
```bash
npm run smoke
```
Validates that the Collector accepts OTLP traces.

### Run Unit Tests
```bash
npm test
```
Tests the span-to-graph transformer logic.

### Transform Sample Data
```bash
npm run transform
```
Demonstrates the transformer on sample GenAI operations.

---

## 🔍 Troubleshooting

### "Langfuse web container not found"
```powershell
# Make sure Langfuse is running
cd C:\path\to\langfuse
docker compose ps

# Then create network and connect
docker network create loopviz
$web = docker compose ps -q langfuse-web
docker network connect --alias langfuse-web loopviz $web
```

### Traces not appearing in Grafana
```powershell
# Check Collector logs
docker compose logs collector

# Verify Langfuse connection
docker compose logs collector | Select-String -Pattern "langfuse|export"

# Ensure environment variables are set
docker compose config | Select-String "LANGFUSE"
```

### Collector startup fails
```powershell
# Check collector configuration
docker compose logs collector -f

# Common issues:
# - LANGFUSE_PROJECT_ID not set
# - LANGFUSE_SECRET_KEY not set  
# - Langfuse web not on shared network
```

### Port already in use
```powershell
# Find what's using port 4318
netstat -ano | Select-String ":4318"

# Or use Docker's port mapping override
# Edit docker-compose.yml ports section
```

---

## 📚 Documentation Files

- **README.md** - Full setup and usage guide
- **IMPLEMENTATION.md** - Detailed component documentation
- **profile.schema.json** - JSON Schema specification
- **launcher.mjs** - Reference launcher implementation
- **profiles/** - Example instrumentation profiles

---

## 🚀 Next Steps

### For Local Development
1. ✓ Stack running
2. ✓ Traces flowing to Grafana/Langfuse
3. → Instrument your application
4. → Explore traces in Grafana
5. → Use span-to-graph for operation analysis

### For Production Deployment
1. → Implement authenticated OTLP endpoints (mTLS)
2. → Set up proper credential management
3. → Implement profile registry with versioning
4. → Add tenant isolation and multi-tenancy
5. → Implement attribute redaction/allowlisting
6. → Set up retention policies and monitoring
7. → Add access controls and audit logging

---

## 🔐 Security Notes

**Current Setup:** Local development only
- Unauthenticated OTLP receivers
- Plaintext HTTP within Docker networks
- No attribute filtering

**For Production:**
- Authenticated endpoints (OAuth2, mTLS)
- TLS everywhere
- Secrets management (vault, sealed secrets)
- Attribute allowlisting/redaction
- Access controls and audit trails
- Rate limiting and quotas

---

## 📖 Useful Links

- [Langfuse OTLP Integration](https://langfuse.com/integrations/native/opentelemetry)
- [OpenTelemetry GenAI Conventions](https://github.com/open-telemetry/semantic-conventions-genai)
- [Grafana Tempo Setup](https://grafana.com/docs/tempo/latest/set-up-for-tracing/)
- [OTel Collector Docs](https://opentelemetry.io/docs/collector/)
- [JSON Schema 2020-12](https://json-schema.org/draft/2020-12/json-schema-core.html)

---

## 💡 Tips

### View All Services
```powershell
docker compose ps
```

### Check Service Logs
```powershell
docker compose logs -f collector  # Collector logs
docker compose logs -f tempo      # Tempo logs
docker compose logs -f grafana    # Grafana logs
```

### Stop Everything (Local Only)
```powershell
docker compose down
# Note: Langfuse keeps running
# Volumes persist (traces still there)
```

### Restart Services
```powershell
docker compose restart
```

### View Collector Configuration
```powershell
cat collector-config.yml
```

### Access Service UIs
- Grafana: http://localhost:3001 (admin/password)
- Tempo API: http://localhost:3200
- Collector: http://localhost:4318 (OTLP receiver)

---

**Questions?** Check [README.md](./README.md) or [IMPLEMENTATION.md](./IMPLEMENTATION.md) for detailed docs.
