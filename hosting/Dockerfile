# The RightThere server. See docs/hosting.md.
FROM node:24-trixie-slim AS build
WORKDIR /app
RUN npm install --global pnpm@12.30.1
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml NOTICE ./
COPY packages/llm/package.json packages/llm/
COPY packages/server/package.json packages/server/
COPY packages/web/package.json packages/web/
RUN pnpm install --frozen-lockfile --filter @rightthere/server... --filter @rightthere/web...
COPY packages/llm packages/llm
COPY packages/server packages/server
COPY packages/web packages/web
RUN pnpm --filter @rightthere/web build && rm -rf packages/web/node_modules

FROM node:24-trixie-slim
# Claude Code is not part of RightThere. Build with INSTALL_CLAUDE=true to use your own plan with it.
ARG INSTALL_CLAUDE=false
RUN if [ "$INSTALL_CLAUDE" = true ]; then npm install --global @anthropic-ai/claude-code; fi
WORKDIR /app
COPY --from=build /app .
COPY LICENSE NOTICE ./
RUN mkdir -p /data /home/node/.claude && chown node:node /data /home/node/.claude
ENV NODE_ENV=production RIGHTTHERE_DATA_DIR=/data RIGHTTHERE_VAULT_KEY_FILE=/run/secrets/vault-key
USER node
VOLUME ["/data", "/home/node/.claude"]
HEALTHCHECK CMD ["node", "-e", "fetch('http://127.0.0.1:8786/').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "packages/server/src/main.ts"]
