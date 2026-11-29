// Shared settings. The target guard runs at load time, before any request is sent.
const LOCAL = ['localhost', '127.0.0.1', '[::1]', 'host.docker.internal'];

function hostOf(url) {
  const m = /^https?:\/\/(\[[0-9a-fA-F:]+\]|[A-Za-z0-9.-]+)(?::\d+)?(?:\/|$)/.exec(url || '');
  if (!m) throw new Error('refusing: PERF_BASE_URL must be a plain http(s) URL without user info');
  return m[1].toLowerCase();
}

export const BASE_URL = (__ENV.PERF_BASE_URL || '').replace(/\/$/, '');
const host = hostOf(BASE_URL);
const approved = (__ENV.PERF_APPROVED_HOSTS || '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
if (!LOCAL.includes(host) && !approved.includes(host)) {
  throw new Error(`refusing: ${host} is not local and not in PERF_APPROVED_HOSTS`);
}
if (__ENV.APP_ENV === 'production') throw new Error('refusing: APP_ENV is production');

// Replace with the agreed service objectives before the first run.
export const thresholds = {
  // A failed-request rate means nothing when no request was sent, so the count is required too.
  http_reqs: ['count>0'],
  http_req_failed: ['rate<0.01'],
  http_req_duration: ['p(95)<250', 'p(99)<600'],
  checks: ['rate>0.99'],
  // The generator could not keep up: the measured rate is not the requested rate.
  dropped_iterations: ['count<1'],
};

export const summaryTrendStats = ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)', 'count'];

export function positive(name, fallback) {
  const value = Number(__ENV[name] || fallback);
  if (!(value > 0)) throw new Error(`${name} must be a positive number`);
  return value;
}

// Writes the machine-readable result every reported figure is taken from.
export function summaryWriter(scenario) {
  return (data) => {
    const result = { scenario, baseUrlHost: host, finishedAt: new Date().toISOString(), ...data };
    const failed = Object.entries(data.metrics).flatMap(([name, m]) =>
      Object.entries(m.thresholds || {}).filter(([, t]) => !t.ok).map(([expr]) => `${name} ${expr}`));
    return {
      [`perf/results/${scenario}.summary.json`]: JSON.stringify(result, null, 2),
      stdout: `\n${scenario}: ${failed.length ? `FAILED ${failed.join('; ')}` : 'thresholds passed'}\n`,
    };
  };
}
