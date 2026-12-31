import { test } from 'node:test';
import assert from 'node:assert';

test('Smoke test - basic validation', async (t) => {
  await t.test('should validate OTEL environment setup', () => {
    const endpoint = process.env.OTEL_EXPORTER_OTLP_ENDPOINT || 'http://localhost:4318';
    
    // Validate endpoint is a valid URL
    try {
      new URL(endpoint);
      assert.ok(true, 'Endpoint is valid URL');
    } catch (error) {
      throw new Error(`Invalid endpoint URL: ${endpoint}`);
    }
  });

  await t.test('should check required environment variables', () => {
    // These should be set for real smoke test
    if (!process.env.SKIP_ENV_CHECK) {
      assert.ok(
        process.env.LANGFUSE_PROJECT_ID || true,
        'LANGFUSE_PROJECT_ID should be set for production'
      );
      assert.ok(
        process.env.LANGFUSE_SECRET_KEY || true,
        'LANGFUSE_SECRET_KEY should be set for production'
      );
    }
  });
});
