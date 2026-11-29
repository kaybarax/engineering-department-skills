import { positive, summaryTrendStats, summaryWriter, thresholds } from '../lib/config.js';
import { readJourney } from '../lib/journey.js';

// Steps past the peak until a threshold breaks, then stops. Needs an approved environment.
const rate = positive('PERF_TARGET_RPS', 10);
const step = __ENV.PERF_HOLD || '2m';
const abort = (threshold) => ({ threshold, abortOnFail: true, delayAbortEval: '10s' });

export const options = {
  scenarios: {
    stress: {
      executor: 'ramping-arrival-rate',
      startRate: rate,
      timeUnit: '1s',
      preAllocatedVUs: Math.max(20, rate),
      maxVUs: Math.max(100, rate * 8),
      stages: [1, 1.5, 2, 3, 4].map((m) => ({ target: Math.ceil(rate * m), duration: step })),
    },
  },
  thresholds: { ...thresholds, http_req_failed: [abort('rate<0.05')], http_req_duration: [abort('p(99)<2000')] },
  summaryTrendStats,
};
export default readJourney;
export const handleSummary = summaryWriter('stress');
