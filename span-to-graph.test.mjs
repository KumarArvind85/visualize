import { test } from 'node:test';
import assert from 'node:assert';
import { SpanToGraphTransformer } from './span-to-graph.mjs';

test('SpanToGraphTransformer', async (t) => {
  await t.test('should identify operation spans correctly', () => {
    const spans = [
      {
        traceId: 'test-trace',
        spanId: 'span-1',
        startTimeUnixNano: '1000000000',
        endTimeUnixNano: '2000000000',
        attributes: { 'gen_ai.operation.name': 'chat' },
      },
      {
        traceId: 'test-trace',
        spanId: 'span-2',
        startTimeUnixNano: '2000000000',
        endTimeUnixNano: '3000000000',
        attributes: { 'gen_ai.operation.name': 'execute_tool' },
      },
      {
        traceId: 'test-trace',
        spanId: 'span-3',
        startTimeUnixNano: '3000000000',
        endTimeUnixNano: '4000000000',
        attributes: { 'other.attribute': 'value' },
      },
    ];

    const transformer = new SpanToGraphTransformer(spans);
    const graph = transformer.transform();

    assert.strictEqual(graph.nodes.length, 2, 'Should have 2 operation nodes');
    assert.strictEqual(graph.timeline.length, 2, 'Timeline should have 2 entries');
  });

  await t.test('should aggregate identical operations', () => {
    const spans = [
      {
        traceId: 'test-trace',
        spanId: 'span-1',
        startTimeUnixNano: '1000000000',
        endTimeUnixNano: '2000000000',
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.model.name': 'gpt-4',
        },
      },
      {
        traceId: 'test-trace',
        spanId: 'span-2',
        startTimeUnixNano: '3000000000',
        endTimeUnixNano': '4000000000',
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.model.name': 'gpt-4',
        },
      },
    ];

    const transformer = new SpanToGraphTransformer(spans);
    const graph = transformer.transform();

    assert.strictEqual(graph.nodes.length, 1, 'Should aggregate to 1 node');
    assert.strictEqual(graph.nodes[0].count, 2, 'Node should have count 2');
  });

  await t.test('should create temporal edges between non-overlapping spans', () => {
    const spans = [
      {
        traceId: 'test-trace',
        spanId: 'span-1',
        startTimeUnixNano: '1000000000',
        endTimeUnixNano: '2000000000',
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.model.name': 'model-a',
        },
      },
      {
        traceId: 'test-trace',
        spanId: 'span-2',
        startTimeUnixNano: '2100000000',
        endTimeUnixNano: '3000000000',
        attributes: {
          'gen_ai.operation.name': 'execute_tool',
          'gen_ai.request.model': 'tool-b',
        },
      },
    ];

    const transformer = new SpanToGraphTransformer(spans);
    const graph = transformer.transform();

    assert.strictEqual(graph.edges.length, 1, 'Should have 1 edge');
    assert.strictEqual(graph.edges[0].label, 'temporal-heuristic', 'Edge should be temporal-heuristic');
  });

  await t.test('should not create edges between overlapping spans', () => {
    const spans = [
      {
        traceId: 'test-trace',
        spanId: 'span-1',
        startTimeUnixNano: '1000000000',
        endTimeUnixNano: '3000000000',
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.model.name': 'model-a',
        },
      },
      {
        traceId: 'test-trace',
        spanId: 'span-2',
        startTimeUnixNano: '2000000000',
        endTimeUnixNano: '4000000000',
        attributes: {
          'gen_ai.operation.name': 'execute_tool',
          'gen_ai.request.model': 'tool-b',
        },
      },
    ];

    const transformer = new SpanToGraphTransformer(spans);
    const graph = transformer.transform();

    assert.strictEqual(graph.edges.length, 0, 'Should have no edges due to overlap');
  });

  await t.test('should preserve timeline with individual span IDs', () => {
    const spans = [
      {
        traceId: 'test-trace',
        spanId: 'span-1',
        parentSpanId: null,
        startTimeUnixNano: '1000000000',
        endTimeUnixNano: '2000000000',
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.model.name': 'gpt-4',
        },
      },
    ];

    const transformer = new SpanToGraphTransformer(spans);
    const graph = transformer.transform();

    assert.strictEqual(graph.timeline.length, 1);
    assert.strictEqual(graph.timeline[0].spanId, 'span-1');
    assert.strictEqual(graph.timeline[0].parentSpanId, null);
  });
});
