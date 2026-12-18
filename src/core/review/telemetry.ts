import type { AgentTool } from '@earendil-works/pi-agent-core';
import type { AssistantMessage } from '@earendil-works/pi-ai';
import { NOOP_TELEMETRY_CONTEXT, type SpanAttributes, type TelemetrySpan } from '@earendil-works/pi-telemetry';
import type { GroupDescription } from './dedup.ts';
import type { Finding, ReviewDiscussion } from '../types.ts';

// The spans and the content of a review run (`export-review-traces` design,
// Decisions 3 and 4). This file names no telemetry backend: it uses only the
// `pi-telemetry` contract.

/** The longest text that a trace holds in one attribute. */
export const MAX_TRACE_TEXT_CHARS = 100_000;

/** Puts `text` into the attributes under `name`, cut at `MAX_TRACE_TEXT_CHARS`.
 * A cut text also gets `<name>.truncated` and `<name>.length`. */
export function textAttributes(name: string, text: string): SpanAttributes {
  if (text.length <= MAX_TRACE_TEXT_CHARS) return { [name]: text };
  return {
    [name]: text.slice(0, MAX_TRACE_TEXT_CHARS),
    [`${name}.truncated`]: true,
    [`${name}.length`]: text.length,
  };
}

/** A span that records nothing: the default when no telemetry is set. */
export const NOOP_SPAN: TelemetrySpan = (() => {
  let captured: TelemetrySpan | undefined;
  void NOOP_TELEMETRY_CONTEXT.startSpan({ name: 'noop' }, (span) => {
    captured = span;
  });
  return captured!;
})();

/** Called for each finding that a check drops, with its reason. */
export type OnDropped = (finding: Finding, reason: string, extra?: SpanAttributes) => void;

/** Adds one `picr.finding.dropped` event to `span` for each dropped finding. */
export function dropRecorder(span: TelemetrySpan): OnDropped {
  return (finding, reason, extra) =>
    span.addEvent('picr.finding.dropped', {
      'picr.file': finding.file,
      'picr.line': finding.line,
      'picr.end_line': finding.endLine,
      'picr.focus': finding.focus,
      'picr.reason': reason,
      ...extra,
    });
}

function resultText(content: readonly { type: string; text?: string }[]): string {
  return content
    .flatMap((block) => (block.type === 'text' && typeof block.text === 'string' ? [block.text] : []))
    .join('\n');
}

/** The same tools, each call in a `picr.tool_call` span under `parent`. The
 * span holds the tool name, the path of `read`, and the result.
 * A result with `isError` gives the status `error` with the result text. */
// Each tool has its own parameter schema, as in the `tools` list of `pi-agent-core`.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function traceTools<T extends AgentTool<any>>(tools: T[], parent: TelemetrySpan): T[] {
  return tools.map(
    (tool) =>
      ({
        ...tool,
        execute: (toolCallId: string, params: unknown, ...rest: unknown[]) =>
          parent.startSpan(
            {
              name: 'picr.tool_call',
              attributes: {
                'picr.tool.name': tool.name,
                'picr.tool.path':
                  typeof (params as { path?: unknown })?.path === 'string'
                    ? (params as { path: string }).path
                    : undefined,
              },
            },
            async (span) => {
              const result = await (tool.execute as (...args: unknown[]) => ReturnType<T['execute']>)(
                toolCallId,
                params,
                ...rest,
              );
              const text = resultText(result.content as { type: string; text?: string }[]);
              span.setAttributes({
                ...textAttributes('picr.tool.result', text),
                'picr.tool.error': result.isError === true,
              });
              if (result.isError === true) {
                span.setStatus({ status: 'error', error: { name: 'ToolError', message: text.slice(0, 500) } });
              }
              return result;
            },
          ),
      }) as T,
  );
}

/** The usage, the cost, and the stop reason of a model request, from its final
 * message. A final message with the stop reason `error` gives the status `error`. */
export function recordModelRequest(span: TelemetrySpan, message: AssistantMessage): void {
  span.setAttributes({
    stop: message.stopReason,
    'usage.input': message.usage.input,
    'usage.output': message.usage.output,
    'usage.cache_read': message.usage.cacheRead,
    'usage.cache_write': message.usage.cacheWrite,
    'cost.total': message.usage.cost.total,
  });
  if (message.stopReason === 'error') {
    span.setStatus({
      status: 'error',
      error: { name: 'provider_error', message: (message.errorMessage ?? '').slice(0, 500) },
    });
  }
}

/** One `picr.response` event for each assistant message: its text, the names
 * of its tool calls, and its stop reason. The thinking text is not recorded. */
export function recordResponses(span: TelemetrySpan, messages: readonly { role: string }[]): void {
  for (const message of messages) {
    if (message.role !== 'assistant') continue;
    const assistant = message as AssistantMessage;
    const text = assistant.content.flatMap((block) => (block.type === 'text' ? [block.text] : [])).join('\n');
    const tools = assistant.content.flatMap((block) => (block.type === 'toolCall' ? [block.name] : []));
    span.addEvent('picr.response', {
      ...textAttributes('picr.response.text', text),
      'picr.response.tool_calls': tools,
      'picr.response.stop_reason': assistant.stopReason,
    });
  }
}

// The outcome of each finding and discussion (`trace-finding-outcomes` design,
// Decision 2). The anchor joins the events of one run to the events of a later run.

/** The place of a finding: its anchor, file, line, and end line, and its summary. Findings on one
 * range share an anchor, so the summary tells them apart within a run. */
function findingPlace(finding: Finding): SpanAttributes {
  return {
    'picr.anchor': finding.anchor,
    'picr.file': finding.file,
    'picr.line': finding.line,
    'picr.end_line': finding.endLine,
    ...textAttributes('picr.summary', finding.summary),
  };
}

/** One `picr.discussion.state` event for each discussion of this tool with an
 * anchor, open or resolved (Decision 6). The event holds counts, never the text
 * of a note. */
export function recordDiscussionStates(span: TelemetrySpan, discussions: readonly ReviewDiscussion[]): void {
  for (const discussion of discussions) {
    if (!discussion.fromThisTool || discussion.anchor === null) continue;
    const last = discussion.notes.at(-1);
    span.addEvent('picr.discussion.state', {
      'picr.discussion_id': discussion.id,
      'picr.anchor': discussion.anchor,
      'picr.file': discussion.file ?? undefined,
      'picr.line': discussion.line ?? undefined,
      'picr.resolved': discussion.resolved,
      'picr.person_notes': discussion.notes.filter((note) => !note.fromThisTool).length,
      'picr.last_note_from_this_tool': last?.fromThisTool ?? false,
    });
  }
}

/** One `picr.finding` event for each finding of the result. */
export function recordFindings(span: TelemetrySpan, findings: readonly Finding[]): void {
  for (const finding of findings) {
    span.addEvent('picr.finding', {
      ...findingPlace(finding),
      'picr.severity': finding.severity,
      'picr.confidence': finding.confidence,
      'picr.relates_to': finding.relatesTo,
    });
  }
}

/** One `picr.finding.deduplicated` event for each finding that enters the deduplication step: the review
 * focus that proposed it, its group, and the outcome (`trace-finding-origin` design, Decisions 1 and 3). */
export function recordDeduplication(
  span: TelemetrySpan,
  findings: readonly Finding[],
  descriptions: readonly GroupDescription[],
): void {
  findings.forEach((finding, index) => {
    const description = descriptions[index] ?? { outcome: 'single' as const };
    span.addEvent('picr.finding.deduplicated', {
      ...findingPlace(finding),
      'picr.focus': finding.focus,
      'picr.dedup.outcome': description.outcome,
      'picr.dedup.group': description.group,
      'picr.corroboration': description.corroboration,
    });
  });
}

/** The `picr.finding.verdict` event of one verdict of the verification step. */
export function recordVerdict(span: TelemetrySpan, finding: Finding, verdict: string, reason: string): void {
  span.addEvent('picr.finding.verdict', {
    ...findingPlace(finding),
    'picr.verdict': verdict,
    ...textAttributes('picr.reason', reason),
  });
}

/** The `picr.discussion.judgment` event of one judgment of the judge. */
export function recordJudgment(
  span: TelemetrySpan,
  discussion: ReviewDiscussion,
  judgment: string,
  reason: string,
): void {
  span.addEvent('picr.discussion.judgment', {
    'picr.discussion_id': discussion.id,
    'picr.anchor': discussion.anchor ?? undefined,
    'picr.file': discussion.file ?? undefined,
    'picr.line': discussion.line ?? undefined,
    'picr.judgment': judgment,
    ...textAttributes('picr.reason', reason),
  });
}

/** The `picr.verify_agent.finding` event of one decision of the verify agent on
 * a finding. `relatesTo` is the ID of the discussion of a kept finding. */
export function recordFindingDecision(
  span: TelemetrySpan,
  finding: Finding,
  decision: string,
  relatesTo: string | undefined,
  reason: string,
): void {
  span.addEvent('picr.verify_agent.finding', {
    ...findingPlace(finding),
    'picr.decision': decision,
    'picr.relates_to': relatesTo,
    ...textAttributes('picr.reason', reason),
  });
}

/** The `picr.verify_agent.declaration` event of one decision of the verify
 * agent on a declaration. */
export function recordDeclarationDecision(
  span: TelemetrySpan,
  discussionId: string,
  anchor: string | null | undefined,
  decision: string,
  reason: string,
): void {
  span.addEvent('picr.verify_agent.declaration', {
    'picr.discussion_id': discussionId,
    'picr.anchor': anchor ?? undefined,
    'picr.decision': decision,
    ...textAttributes('picr.reason', reason),
  });
}
