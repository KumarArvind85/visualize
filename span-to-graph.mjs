/**
 * Span-to-graph transformer: converts normalized, flat spans into an operation graph.
 *
 * Input: JSON array of normalized spans from one trace
 * - traceId, spanId, optional parentSpanId
 * - startTimeUnixNano, endTimeUnixNano (decimal string, nanoseconds)
 * - attributes: plain object
 *
 * Output: nodes (operations), edges (temporal heuristic), timeline
 *
 * Only spans with gen_ai.operation.name = "chat" or "execute_tool" become nodes.
 * Edges connect adjacent non-overlapping events only.
 * Timeline preserves individual span IDs and timestamps.
 */

import fs from 'fs';
import path from 'path';

class SpanToGraphTransformer {
  /**
   * @param {Array} spans - Normalized flat spans from one trace
   */
  constructor(spans) {
    this.spans = spans;
    this.nodes = [];
    this.edges = [];
    this.timeline = [];
  }

  /**
   * Check if a span is a GenAI operation span
   */
  isOperationSpan(span) {
    const opName = span.attributes?.['gen_ai.operation.name'];
    return opName === 'chat' || opName === 'execute_tool';
  }

  /**
   * Check if two time ranges overlap
   */
  overlaps(start1, end1, start2, end2) {
    return start1 < end2 && start2 < end1;
  }

  /**
   * Check if any other span overlaps a time boundary
   */
  hasOverlapAtBoundary(spanIndex, boundaryTime, otherSpans) {
    const span = this.spans[spanIndex];
    const start = BigInt(span.startTimeUnixNano);
    const end = BigInt(span.endTimeUnixNano);
    const boundary = BigInt(boundaryTime);

    return otherSpans.some((idx) => {
      if (idx === spanIndex) return false;
      const other = this.spans[idx];
      const otherStart = BigInt(other.startTimeUnixNano);
      const otherEnd = BigInt(other.endTimeUnixNano);

      return this.overlaps(Number(otherStart), Number(otherEnd), Number(start), Number(end));
    });
  }

  /**
   * Transform spans into nodes, edges, and timeline
   */
  transform() {
    const operationSpans = this.spans
      .map((span, idx) => ({ span, idx }))
      .filter(({ span }) => this.isOperationSpan(span));

    // Build nodes: aggregate identical operation/name pairs
    const nodeMap = new Map();
    operationSpans.forEach(({ span }) => {
      const operationName = span.attributes?.['gen_ai.operation.name'];
      const toolName = span.attributes?.['gen_ai.request.model'] ||
                       span.attributes?.['gen_ai.model.name'] ||
                       'unknown';
      const key = `${operationName}:${toolName}`;

      if (!nodeMap.has(key)) {
        nodeMap.set(key, {
          id: key,
          operation: operationName,
          name: toolName,
          count: 0,
          totalDuration: 0n,
          attributes: span.attributes || {},
        });
      }

      const node = nodeMap.get(key);
      node.count++;

      const start = BigInt(span.startTimeUnixNano);
      const end = BigInt(span.endTimeUnixNano);
      node.totalDuration += end - start;
    });

    this.nodes = Array.from(nodeMap.values()).map((node) => ({
      ...node,
      totalDuration: node.totalDuration.toString(),
      averageDuration: ((node.totalDuration / BigInt(node.count)).toString()),
    }));

    // Build edges: temporal heuristic between adjacent non-overlapping operations
    for (let i = 0; i < operationSpans.length - 1; i++) {
      const current = operationSpans[i];
      const next = operationSpans[i + 1];

      const currentEnd = BigInt(current.span.endTimeUnixNano);
      const nextStart = BigInt(next.span.startTimeUnixNano);

      // Check if adjacent and no overlap
      if (nextStart >= currentEnd) {
        // Verify no other span overlaps the boundary
        const allSpanIndices = this.spans.map((_, idx) => idx);
        const hasOverlap = allSpanIndices.some((idx) => {
          const span = this.spans[idx];
          const start = BigInt(span.startTimeUnixNano);
          const end = BigInt(span.endTimeUnixNano);
          return start < nextStart && end > currentEnd;
        });

        if (!hasOverlap) {
          const currentOp = current.span.attributes?.['gen_ai.operation.name'];
          const currentName = current.span.attributes?.['gen_ai.request.model'] ||
                              current.span.attributes?.['gen_ai.model.name'] ||
                              'unknown';
          const nextOp = next.span.attributes?.['gen_ai.operation.name'];
          const nextName = next.span.attributes?.['gen_ai.request.model'] ||
                           next.span.attributes?.['gen_ai.model.name'] ||
                           'unknown';

          this.edges.push({
            from: `${currentOp}:${currentName}`,
            to: `${nextOp}:${nextName}`,
            label: 'temporal-heuristic',
            gap: (nextStart - currentEnd).toString(),
          });
        }
      }
    }

    // Build timeline: preserve individual span IDs and timestamps
    this.timeline = operationSpans.map(({ span, idx }) => ({
      spanId: span.spanId,
      parentSpanId: span.parentSpanId,
      operation: span.attributes?.['gen_ai.operation.name'],
      name: span.attributes?.['gen_ai.request.model'] ||
            span.attributes?.['gen_ai.model.name'] ||
            'unknown',
      startTimeUnixNano: span.startTimeUnixNano,
      endTimeUnixNano: span.endTimeUnixNano,
      attributes: span.attributes || {},
    }));

    return {
      traceId: this.spans[0]?.traceId,
      nodes: this.nodes,
      edges: this.edges,
      timeline: this.timeline,
    };
  }
}

/**
 * Load and transform spans from JSON file
 */
async function transformSpans(filePath) {
  try {
    const fileContent = fs.readFileSync(filePath, 'utf-8');
    const spans = JSON.parse(fileContent);

    if (!Array.isArray(spans) || spans.length === 0) {
      console.error('Input must be a non-empty JSON array of spans');
      process.exit(1);
    }

    const transformer = new SpanToGraphTransformer(spans);
    const graph = transformer.transform();

    console.log(JSON.stringify(graph, null, 2));
  } catch (error) {
    console.error(`Error transforming spans: ${error.message}`);
    process.exit(1);
  }
}

// CLI entry point
if (process.argv.length > 2) {
  const inputFile = process.argv[2];
  transformSpans(inputFile);
} else {
  console.error('Usage: node span-to-graph.mjs <spans.json>');
  process.exit(1);
}

export { SpanToGraphTransformer };
