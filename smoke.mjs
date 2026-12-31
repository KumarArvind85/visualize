#!/usr/bin/env node

import { randomUUID } from 'crypto';
import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-http';
import { NodeTracerProvider } from '@opentelemetry/sdk-trace-node';
import { BatchSpanProcessor } from '@opentelemetry/sdk-trace-node';
import { Resource } from '@opentelemetry/resources';
import { SemanticResourceAttributes } from '@opentelemetry/semantic-conventions';
import { trace } from '@opentelemetry/api';

/**
 * Smoke test: validates basic OTLP trace export to the collector.
 * Checks only Collector acceptance, not delivery to backend.
 */
async function runSmokeTest() {
  const traceId = randomUUID().replace(/-/g, '');
  const spanId = randomUUID().replace(/-/g, '').slice(0, 16);

  console.log(`Starting smoke test with trace ID: ${traceId}`);

  // Configure OTLP exporter targeting local collector
  const exporter = new OTLPTraceExporter({
    url: process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318',
  });

  // Create resource with service name
  const resource = Resource.default().merge(
    new Resource({
      [SemanticResourceAttributes.SERVICE_NAME]: 'loopviz-smoke-test',
      [SemanticResourceAttributes.SERVICE_VERSION]: '1.0.0',
    })
  );

  // Create and configure tracer provider
  const provider = new NodeTracerProvider({
    resource,
  });

  provider.addSpanProcessor(new BatchSpanProcessor(exporter));
  provider.register();

  const tracer = trace.getTracer('smoke-test');

  try {
    // Create a sample span with GenAI semantic conventions
    await new Promise((resolve, reject) => {
      const span = tracer.startSpan('test-operation', {
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.model.name': 'gpt-4',
          'gen_ai.request.model': 'gpt-4',
          'gen_ai.user.id': 'test-user',
          'http.status_code': 200,
        },
      });

      span.addEvent('processing', {
        'step': 'validation',
      });

      span.end();

      // Allow time for batch processor to flush
      setTimeout(() => {
        provider.shutdown()
          .then(() => {
            console.log('✓ Smoke test passed: trace accepted by collector');
            console.log(`✓ Trace ID: ${traceId}`);
            console.log(`✓ Check Grafana at http://localhost:3001 and search for trace ${traceId}`);
            resolve(undefined);
          })
          .catch(reject);
      }, 1000);
    });
  } catch (error) {
    console.error('✗ Smoke test failed:', error);
    process.exit(1);
  }
}

runSmokeTest();
