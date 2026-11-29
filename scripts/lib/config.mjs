// Project-wide settings for the validator, catalogue and installer. Change policy here, not in the code.

export const CATALOG_NAME = 'engineering-department-skills';

/** Order is the order of the catalogue. */
export const DEPARTMENTS = [
  'engineering-foundations',
  'engineering-process',
  'workspace-topologies',
  'node-ts-code-quality',
  'backend-apis-gateway',
  'web-frontends',
  'mobile-frontends',
  'design-system-ui',
  'data-databases-workers',
  'smart-contracts-networks',
  'modern-blockchain-capabilities',
  'infrastructure-deployment',
  'observability-security',
  'qa-testing-cicd',
  'ai-agent-platform-services',
];

export const FRONTMATTER_KEYS = ['name', 'description', 'license', 'compatibility', 'metadata', 'allowed-tools'];
export const METADATA_KEYS = ['department', 'requires', 'kind', 'last-verified', 'internal'];
export const KINDS = ['process'];
export const DESCRIPTION_MIN = 60;
export const DESCRIPTION_MAX = 240;
export const MAX_LINES = 250;

/** Foundation skills: the working rules point at these two, so they do not carry the block. */
export const NO_WORKING_RULES = ['agent-working-agreement', 'engineering-contract'];
/** Reference documents with their own structure; every other rule still applies to them. */
export const FREE_FORM = ['agent-working-agreement', 'engineering-contract', 'software-engineering-architecture-patterns'];

export const STANDARD_SECTIONS = [
  'Purpose & When to Use',
  'Architecture & Design Pattern Mandate',
  'Working Rules',
  'Topology & Execution Mode',
  'Handoff Contract',
  'Prerequisites & Latest-Version Check',
  'Inputs to Confirm',
  'Step-by-Step Procedure',
  'Owned Files & Environment Contract',
  'Verification & Smoke Tests',
  'Common Failure Modes & Rollback',
];
/** Each entry: any one of the listed headings. */
export const PROCESS_SECTIONS = [
  ['Purpose & When to Use'],
  ['Working Rules'],
  ['Procedure', 'Step-by-Step Procedure'],
  ['Verification', 'Verification & Smoke Tests'],
];
export const STANDARD_REQUIRES = ['agent-working-agreement', 'engineering-contract', 'software-engineering-architecture-patterns'];
export const RULES_REQUIRES = ['agent-working-agreement', 'engineering-contract'];

export const RULES_START = '<!-- working-rules:start -->';
export const RULES_END = '<!-- working-rules:end -->';

/** Names used in earlier versions. Never a valid reference. */
export const RETIRED_NAMES = [
  'ci-cd-github-actions', 'opentelemetry-observability', 'docker-compose-local-infra', 'ci-github-actions-pipeline',
  'opentelemetry-jaeger-setup', 'playwright-e2e-visual-testing', 'docker-production-hardening', 'nestjs-backend-service',
  'bun-elysia-api-service', 'opentelemetry-jaeger-observability', 'vps-production-deploy', 'sentry-error-monitoring',
  'observability-otel-prometheus', 'docker-containerization', 'integration-testing-suite', 'cdn-reverse-proxy-vps',
  'vps-cloud-hardening', 'k6-load-testing', 'api-gateway-elysia-bun', 'openapi-contract-governance',
  'testing-vitest-jest', 'playwright-e2e-testing', 'jest-unit-integration-testing',
];

/** A backticked name with one of these shapes is treated as a skill reference wherever it appears. */
export const SKILL_LIKE = [
  /-(bootstrap|deployment|orchestrator|hardening|linting|governance|tracing)$/,
  /^(smart-contract|blockchain)-/,
];

/** Skill-shaped names that are not skills (example services, packages, CLI tools). */
export const REFERENCE_ALLOWLIST = [
  'blockchain-ingestion', // example worker service name
];

/** Port registry label in engineering-contract -> skills that must use that port. null = not a skill of its own. */
export const PORT_OWNERS = {
  'Next.js web': ['nextjs-web-bootstrap'],
  'React SPA (Vite)': ['react-vite-spa-bootstrap'],
  'NestJS API': ['nestjs-api-bootstrap'],
  'Bun/Elysia API': ['bun-elysia-api-bootstrap'],
  'realtime': ['realtime-websockets-sse'],
  'admin dashboard': ['admin-dashboard-bootstrap'],
  'chain ingestion worker': ['blockchain-ingestion-worker'],
  'queue worker': ['async-queue-workflow-service'],
  'notifications': ['notifications-email-service'],
  'billing': ['billing-payments-service'],
  'media': ['object-storage-media-pipeline'],
  'search/flags': ['search-analytics-feature-flags'],
  'audit': ['audit-logging-rbac-service'],
  'identity provider': ['identity-provider-auth-contract'],
  'auth module, when run separately': ['identity-provider-auth-contract'],
  'stablecoin payments': ['blockchain-stablecoin-payments'],
  'account abstraction': ['blockchain-account-abstraction'],
  'cross-chain': ['blockchain-cross-chain-interop'],
  'restaking': ['blockchain-restaking-security'],
  'DePIN': ['blockchain-depin'],
  'AI-agent wallets': ['blockchain-ai-agent-wallets'],
  'compliance identity': ['blockchain-compliance-identity'],
  'RWA': ['blockchain-rwa-tokenization'],
  'ZK': ['blockchain-zk-privacy'],
  'Grafana': [],
  'API gateway / GraphQL BFF': ['elysia-api-gateway-bootstrap', 'gateway-graphql-mobile-bff'],
  'Angular web': ['angular-web-bootstrap'],
  'FastAPI': ['python-fastapi-pydantic-bootstrap'],
  'Go HTTP': ['go-service-bootstrap'],
  'Go gRPC': [],
  'Prometheus': [],
};

/** Env names that contradict engineering-contract -> the contract name. */
export const ENV_ALIASES = {
  MONGO_URI: 'MONGODB_URI', MONGO_URL: 'MONGODB_URI', MONGODB_URL: 'MONGODB_URI',
  REDIS_URI: 'REDIS_URL',
  POSTGRES_URL: 'DATABASE_URL', POSTGRESQL_URL: 'DATABASE_URL', DIRECT_URL: 'DATABASE_DIRECT_URL',
  CORS_ORIGIN: 'CORS_ALLOWED_ORIGINS', CORS_ORIGINS: 'CORS_ALLOWED_ORIGINS', ALLOWED_ORIGINS: 'CORS_ALLOWED_ORIGINS',
  JWT_SECRET: 'AUTH_JWKS_URL (no shared HMAC secret)', JWT_ISSUER: 'AUTH_ISSUER', JWT_AUDIENCE: 'AUTH_AUDIENCE',
  JWKS_URL: 'AUTH_JWKS_URL', JWKS_URI: 'AUTH_JWKS_URL', JWT_JWKS_URL: 'AUTH_JWKS_URL',
  S3_BUCKET_NAME: 'S3_BUCKET', S3_ACCESS_KEY: 'S3_ACCESS_KEY_ID', S3_SECRET_KEY: 'S3_SECRET_ACCESS_KEY',
};

/** Where each harness reads project skills (see README for the sources). */
export const AGENT_DIRS = {
  codex: '.agents/skills',
  antigravity: '.agents/skills',
  cursor: '.agents/skills',
  devin: '.agents/skills',
  windsurf: '.agents/skills',
  gemini: '.agents/skills',
  opencode: '.agents/skills',
  claude: '.claude/skills',
  copilot: '.github/skills',
};
export const DEFAULT_DEST = '.agents/skills';
/** Own always-loaded file: gets an @AGENTS.md import, because it can hide AGENTS.md or be read instead of it. */
export const AGENT_POINTERS = { claude: 'CLAUDE.md', gemini: 'GEMINI.md' };
/** Claude Code: 1% of a 200K-token window, about 8,000 characters. Codex: 8,000 characters when the window is unknown. */
export const LISTING_BUDGET_CHARS = 8000;

// Plugin limits, read on 2026-11-29. Pages: OA = https://developers.openai.com/plugins/deploy/submission-errors.md,
// AN = https://claude.com/docs/plugins/pre-submission-checklist.md
/** OA skill_identity_too_long: `plugin-name:skill-name`. */
export const PLUGIN_SKILL_ID_MAX = 64;
/** AN: more files are held for a reviewer. */
export const PLUGIN_MAX_FILES = 512;
/** AN: a file that is not an image or font must stay under 256 KiB. */
export const PLUGIN_MAX_FILE_BYTES = 262143;
/** AN: listing icon under 2 MB. */
export const PLUGIN_ICON_MAX_BYTES = 1999999;
/** OA final directory submission. */
export const PLUGIN_DISPLAY_NAME_MAX = 30;
export const PLUGIN_TAGLINE_MAX = 30;
/** Devin marketplace README: about 200. */
export const PLUGIN_DESCRIPTION_MAX = 200;
/** Anthropic directory policy asks for three examples; OA allows three prompts of 128 characters. */
export const PLUGIN_PROMPTS = 3;
export const PLUGIN_PROMPT_MAX = 128;
/** awesome-copilot. */
export const PLUGIN_KEYWORDS_MAX = 10;
/** AN: words outside code blocks. */
export const PLUGIN_README_MIN_WORDS = 40;
/** Vendor name rules: whole words that a pack name must not contain. */
export const PLUGIN_NAME_BANNED = [
  'claude', 'anthropic', 'openai', 'codex', 'chatgpt', 'gemini', 'antigravity', 'google',
  'cursor', 'copilot', 'github', 'devin', 'windsurf', 'plugin', 'mcp',
];
