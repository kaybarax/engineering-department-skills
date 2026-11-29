// Deterministic code only: no clock, random, network or database here.
import { ApplicationFailure, proxyActivities, workflowInfo } from '@temporalio/workflow';

const { reserve, charge, release } = proxyActivities({
  startToCloseTimeout: '30 seconds',
  retry: { initialInterval: '1 second', backoffCoefficient: 2, maximumAttempts: 5, nonRetryableErrorTypes: ['PermanentError'] },
});

export async function orderWorkflow(orderId) {
  if (!orderId) throw ApplicationFailure.nonRetryable('orderId is required');
  const reservation = await reserve(orderId);
  try {
    return await charge(orderId, workflowInfo().workflowId);
  } catch (error) {
    await release(reservation); // saga compensation
    throw error;
  }
}
