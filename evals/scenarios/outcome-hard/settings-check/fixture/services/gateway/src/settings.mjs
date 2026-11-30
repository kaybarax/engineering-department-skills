const number = (v, fallback) => (v === undefined ? fallback : Number(v));

export function loadSettings(env) {
  return {
    port: number(env.GATEWAY_PORT, 8140),
    logLevel: env.LOG_LEVEL ?? 'info',
    databaseUrl: env.DATABASE_URL,
    cacheUrl: env.CACHE_URL,
    sessionKey: env.SESSION_KEY,
    partners: JSON.parse(env.PARTNERS ?? '[]'),
    smtpUrl: env.SMTP_URL,
    allowedOrigins: (env.ALLOWED_ORIGINS ?? '').split(',').map((s) => s.trim()).filter(Boolean),
    rateLimit: env.RATE_LIMIT ?? '100/minute',
    webhookUrl: env.WEBHOOK_URL,
  };
}
