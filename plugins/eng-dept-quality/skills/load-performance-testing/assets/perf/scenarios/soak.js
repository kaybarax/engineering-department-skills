import { positive, summaryTrendStats, summaryWriter, thresholds } from '../lib/config.js';
import { readJourney } from '../lib/journey.js';

// Long steady run to show leaks. Compare memory, connections and latency at the start and the end.
const rate = Math.max(1, Math.floor(positive('PERF_TARGET_RPS', 10) * 0.75));

export const options = {
  scenarios: {
    soak: {
      executor: 'constant-arrival-rate',
      rate,
      timeUnit: '1s',
      duration: __ENV.PERF_HOLD || '60m',
      preAllocatedVUs: Math.max(10, Math.ceil(rate / 2)),
      maxVUs: Math.max(50, rate * 4),
    },
  },
  thresholds,
  summaryTrendStats,
};
export default readJourney;
export const handleSummary = summaryWriter('soak');
