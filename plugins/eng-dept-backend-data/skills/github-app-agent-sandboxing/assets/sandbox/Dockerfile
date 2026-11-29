# Agent image: toolchain + agent CLI. No secrets, no repository content.
# Add your project's toolchain here (pinned), then rebuild.
FROM node:24-bookworm-slim@sha256:873f586f3794f52281bd039bf02c048a0be08fde619338f9941bad1eb6b34530
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates ripgrep \
 && rm -rf /var/lib/apt/lists/*
RUN npm install -g @anthropic-ai/claude-code@2.1.332 && npm cache clean --force
COPY agent-entrypoint.sh /usr/local/bin/agent-entrypoint
USER node
WORKDIR /work
ENTRYPOINT ["/usr/local/bin/agent-entrypoint"]
