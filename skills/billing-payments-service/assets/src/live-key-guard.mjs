// Call once at startup, and liveModeMatches() on every verified webhook event. Default deny.
const LIVE = /^(sk|rk)_live_/;
const TEST = /^(sk|rk)_test_/;
export function assertKeyMatchesEnv({ appEnv, stripeSecretKey, allowLive }) {
  if (!['local', 'test', 'staging', 'production'].includes(appEnv)) throw new Error('APP_ENV must be local, test, staging or production');
  const live = LIVE.test(stripeSecretKey ?? '');
  const test = TEST.test(stripeSecretKey ?? '');
  if (!live && !test) throw new Error('STRIPE_SECRET_KEY is not a recognised secret or restricted key');
  if (live && appEnv !== 'production') throw new Error(`live key refused in APP_ENV=${appEnv}`);
  if (live && allowLive !== 'true') throw new Error('live key refused: BILLING_ALLOW_LIVE is not "true"');
  if (test && appEnv === 'production') throw new Error('test key refused in production');
}
export const liveModeMatches = (livemode, appEnv) => livemode === (appEnv === 'production');
