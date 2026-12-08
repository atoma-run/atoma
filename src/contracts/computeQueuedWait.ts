import { z } from 'zod';

/**
 * Why a QUEUED Compute run has not started, when the cause is its own
 * computer (additive, 2026-12-08): Atoma Compute is not connected there, was
 * paused by its person, runs another run, or lost its access. Host facts read
 * from the product store on any process; absent when the computer is ready or
 * its state is unknown, and the run then waits for a slot like any other. It
 * picks a sentence, never an admission: `assign` rechecks everything.
 */
export const computeQueuedWaitSchema = z.object({
  reason: z.enum(['disconnected', 'not-accepting', 'busy', 'access-unavailable']),
}).strict();
export type ComputeQueuedWait = z.infer<typeof computeQueuedWaitSchema>;
/** Viewer-neutral: other members read them too. */
export const COMPUTE_QUEUED_WAIT_MESSAGES: Record<ComputeQueuedWait['reason'], string> = {
  disconnected: 'This run is waiting for its computer: Atoma Compute is not connected there. It starts by itself once Atoma Compute is open and connected on that computer.',
  'not-accepting': 'This run is waiting for its computer: Atoma Compute is paused there. It starts by itself once Atoma Compute accepts work again on that computer.',
  busy: 'This run is waiting for its computer, which is carrying out another run. It starts by itself when that run ends.',
  'access-unavailable': 'This run is waiting for a computer whose access was withdrawn. Cancel it and choose another computer in Project settings.',
};
/** Before a start (`atoma_project_readiness`): what a new run would wait for on the project's computer. */
export const COMPUTE_TARGET_WAIT_MESSAGES: Record<ComputeQueuedWait['reason'], string> = {
  disconnected: 'Atoma Compute is not connected on this project\'s computer. A run started now waits until it is open and connected there.',
  'not-accepting': 'Atoma Compute is paused on this project\'s computer. A run started now waits until it accepts work again there.',
  busy: 'This project\'s computer is carrying out another run. A run started now waits until that run ends.',
  'access-unavailable': 'Access was withdrawn from this project\'s computer. Choose another computer in Project settings before starting a run.',
};
