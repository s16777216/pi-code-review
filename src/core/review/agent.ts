import { arr, int, lit, obj, opt, str, union } from '@earendil-works/pi-schema';
import type { AgentTool } from '@earendil-works/pi-agent-core';
import { silentLogger, type Logger } from '../../logger.ts';
import { ReviewFailureError, validateFinding, type ParsedReviewOutput } from './findings.ts';

/** The agent loop has no turn limit of its own, so the tool caps how many
 * `submit_review` calls one run accepts. */
export const MAX_SUBMIT_ATTEMPTS = 5;

const SubmitReviewParams = obj(
  {
    findings: arr(
      obj(
        {
          file: str(),
          line: int({ description: 'The first line of the problem.' }),
          endLine: opt(
            int({ description: 'The last line of the problem. Leave it out when the problem is on one line.' }),
          ),
          severity: union([lit('critical'), lit('high'), lit('medium'), lit('low'), lit('pre_existing')]),
          summary: str(),
        },
        { open: true },
      ),
    ),
  },
  { open: true },
);

/** The submit-review tool: the agent's only way to report its findings. Each call stands on its own and replaces any
 * earlier call in the same run. A call with one invalid item is rejected
 * whole; the agent may call the tool again, up to `MAX_SUBMIT_ATTEMPTS` times
 * per run (`submit-review-via-tool` design, Decisions 2 and 3). */
export function createSubmitReviewTool(
  onSubmit: (output: ParsedReviewOutput) => void,
  logger: Logger = silentLogger(),
): AgentTool<typeof SubmitReviewParams> {
  let calls = 0;

  return {
    name: 'submit_review',
    label: 'Submit review',
    description:
      "Submits the review's findings. Call this once, when you are done reviewing, with your complete set of findings.",
    parameters: SubmitReviewParams,
    async execute(_toolCallId, params) {
      calls += 1;
      const atLimit = calls >= MAX_SUBMIT_ATTEMPTS;

      const errors: string[] = [];
      const findings = params.findings.flatMap((item, index) => {
        try {
          // A review agent does not link a finding to a discussion. The verify agent does.
          // A `relatesTo` that a model still sends is ignored (`remove-discussions-from-review-agent` design, Decision 2).
          const { relatesTo: _ignored, ...withoutLink } = item as typeof item & { relatesTo?: unknown };
          return [validateFinding(withoutLink, index)];
        } catch (error) {
          if (!(error instanceof ReviewFailureError)) throw error;
          errors.push(error.message);
          return [];
        }
      });

      if (errors.length > 0) {
        logger.warn({ errors }, 'rejected a submit_review call with an invalid finding');
        const text = atLimit
          ? `submit_review can be called at most ${MAX_SUBMIT_ATTEMPTS} times in one review; this call is invalid and was the last one allowed:\n${errors.join('\n')}`
          : `This submit_review call is invalid and none of it was kept. Fix every issue below and call submit_review again with your complete, corrected findings:\n${errors.join('\n')}`;
        return { content: [{ type: 'text', text }], details: null, isError: true, terminate: atLimit };
      }

      onSubmit({ findings });
      return { content: [{ type: 'text', text: 'Review submitted.' }], details: null, terminate: true };
    },
  };
}
