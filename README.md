# Loopviz Starter

A local-development OpenTelemetry tracing infrastructure starter with Langfuse v4, Grafana, and Tempo.

**Note:** This is a local-development starter, not a universal instrumentation product. The admin UI, registry, launcher, adapters, metrics, and automatic normalization are not implemented.

## Prerequisites

- Docker Desktop with Compose
- Node.js 18 or higher
- **Langfuse v4** running independently (see [Langfuse Docker Compose setup](https://langfuse.com/self-hosting/deployment/docker-compose))

## Quick Start

### 1. Set up Langfuse and Docker network

Create a shared Docker network and connect your Langfuse web container:

```powershell
docker network create loopviz
$web = docker compose ps -q langfuse-web
if (-not $web) { throw "Langfuse web container not found" }
docker network connect --alias langfuse-web loopviz $web
```

### 2. Configure and start Loopviz

From the loopviz starter directory, set environment variables and start the stack:

```powershell
$env:LANGFUSE_PROJECT_ID = '<your-project-id>'
$env:LANGFUSE_SECRET_KEY = '<your-secret-key>'
$env:GRAFANA_ADMIN_PASSWORD = '<choose-a-strong-password>'
docker compose up -d
docker compose ps
```

### 3. Run the smoke test

```powershell
npm install
npm run smoke
```

The smoke test validates basic OTLP trace export to the Collector. Watch for the printed trace ID.

### 4. View traces

- **Grafana:** Open http://localhost:3001, sign in as `admin` with your configured password, select **Explore > Tempo**, and search by the trace ID
- **Langfuse:** Open your Langfuse UI, search for the same trace ID (ingestion is asynchronous)

## Docker Stack

| Service   | Port | Purpose                           |
|-----------|------|-----------------------------------|
| Collector | 4318 | OTLP HTTP receiver                |
| Tempo     | 3200 | Trace storage and querying        |
| Grafana   | 3001 | Visualization and exploration     |

## Available Commands

```bash
npm run smoke       # Run smoke test
npm run transform   # Transform sample spans to graph
npm test           # Run all tests
```

## Configuration Files

- **`collector-config.yml`** - OpenTelemetry Collector: receivers, processors, exporters
- **`tempo-config.yml`** - Tempo: local trace storage and querying
- **`profile.schema.json`** - Instrumentation profile schema (design only)

## Profile Schema

The `profile.schema.json` defines the configuration contract for instrumentation profiles. It is JSON Schema draft 2020-12 and includes:

- **Source:** Adapter, SDK, harness, and agent identifiers (must come from a versioned capability catalog)
- **Export:** OTLP endpoint, protocol, service name, and credential references
- **Capture:** Content capture level (none, metadata-only, redacted, full)
- **Sampling:** Trace sampling configuration

Example profile:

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

## Span-to-Graph Transformer

Converts normalized, flat spans from a single trace into an operation graph.

### Input Format

JSON array of normalized spans with:
- `traceId`, `spanId`, optional `parentSpanId`
- `startTimeUnixNano`, `endTimeUnixNano` (decimal string, nanoseconds)
- `attributes`: plain object

### Usage

```bash
node span-to-graph.mjs sample-spans.json
```

### Output

```json
{
  "traceId": "...",
  "nodes": [
    {
      "id": "operation:name",
      "operation": "chat",
      "name": "gpt-4",
      "count": 2,
      "totalDuration": "1000000000",
      "averageDuration": "500000000"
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
      "endTimeUnixNano": "..."
    }
  ]
}
```

**Algorithm notes:**
- Only spans with `gen_ai.operation.name` = `chat` or `execute_tool` become nodes
- Identical operation/name pairs are aggregated
- Edges connect adjacent non-overlapping events only
- Edge label is always `temporal-heuristic` (not causal)
- Timeline preserves individual span IDs and timestamps
- O(n²) complexity; intended for small traces

## Troubleshooting

### Grafana refuses connections on localhost:3001

Install and start Docker Desktop, then complete the network and environment
setup above before running `docker compose up -d`. Check the containers with
`docker compose ps -a` and inspect startup errors with
`docker compose logs grafana tempo`. A refused connection means Grafana is not
listening on that port; the URL alone does not start the stack.

### Traces not appearing in Grafana/Langfuse

1. Check collector logs:
   ```powershell
   docker compose logs collector
   ```

2. Verify Langfuse web container is on the shared network:
   ```powershell
   docker network inspect loopviz
   ```

3. Confirm environment variables are set:
   ```powershell
   docker compose config | Select-String LANGFUSE
   ```

4. Check Langfuse project ID and secret key are correct

### Collector startup fails

- Verify `LANGFUSE_PROJECT_ID` and `LANGFUSE_SECRET_KEY` environment variables are set
- Ensure Langfuse web container is running and on the `loopviz` network
- Check collector-config.yml syntax

## Stopping the Stack

```powershell
docker compose down
```

This stops only the loopviz starter; Langfuse continues running. Volumes persist.

## Security Notes

**Local development only.** This starter:
- Accepts unauthenticated telemetry on loopback
- Uses plaintext HTTP within Docker networks
- Does not redact attributes, events, or URLs
- Does not enforce the proposed profile

For production:
- Add authenticated/TLS endpoints
- Implement tenant isolation and secrets management
- Configure vetted allowlisting/redaction at ingestion
- Set up retention policies and access controls
- Monitor and audit all telemetry

## References

- [Langfuse OTLP Integration](https://langfuse.com/integrations/native/opentelemetry)
- [OpenTelemetry GenAI Semantic Conventions](https://github.com/open-telemetry/semantic-conventions-genai)
- [Grafana Tempo Documentation](https://grafana.com/docs/tempo/)
- [OpenTelemetry Documentation](https://opentelemetry.io/docs/)
# visualize
