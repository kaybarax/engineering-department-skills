import { positive, summaryTrendStats, summaryWriter, thresholds } from '../lib/config.js';
import { readJourney } from '../lib/journey.js';

// Arrival rate is an open model: slow responses do not slow the arrivals down.
const rate = positive('PERF_TARGET_RPS', 10);
const hold = __ENV.PERF_HOLD || '5m';
const ramp = __ENV.PERF_RAMP || '1m';

export const options = {
  scenarios: {
    load: {
      executor: 'ramping-arrival-rate',
      startRate: 1,
      timeUnit: '1s',
      preAllocatedVUs: Math.max(10, Math.ceil(rate / 2)),
      maxVUs: Math.max(50, rate * 4),
      stages: [{ target: rate, duration: ramp }, { target: rate, duration: hold }],
    },
  },
  thresholds,
  summaryTrendStats,
};
export default readJourney;
export const handleSummary = summaryWriter('load');
