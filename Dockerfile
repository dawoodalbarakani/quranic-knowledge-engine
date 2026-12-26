# syntax=docker/dockerfile:1.7

FROM node:22-alpine AS builder
WORKDIR /app

ENV NEXT_TELEMETRY_DISABLED=1

COPY package.json ./
COPY apps ./apps
COPY packages ./packages
COPY database ./database
COPY scripts ./scripts
COPY resources ./resources

RUN npm install --workspaces --include-workspace-root --no-audit --no-fund
RUN npm run mcp:build
RUN npm run build

# Ensure Next.js standalone bundle includes static assets cleanly regardless of monorepo nesting
RUN if [ -d /app/apps/web/.next/standalone/apps/web/.next ]; then \
      cp -r /app/apps/web/.next/static /app/apps/web/.next/standalone/apps/web/.next/static; \
    elif [ -d /app/apps/web/.next/standalone/.next ]; then \
      cp -r /app/apps/web/.next/static /app/apps/web/.next/standalone/.next/static; \
    fi

FROM node:22-alpine AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0
ENV QKE_MCP_HOST=0.0.0.0
ENV QKE_MCP_PORT=3100

RUN apk add --no-cache wget ca-certificates

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/apps/web/.next/standalone ./apps/web/.next/standalone
COPY --from=builder /app/apps/mcp/package.json ./apps/mcp/package.json
COPY --from=builder /app/apps/mcp/dist ./apps/mcp/dist
COPY --from=builder /app/database ./database
COPY --from=builder /app/scripts ./scripts
COPY --from=builder /app/packages ./packages
COPY --from=builder /app/resources ./resources
COPY docker/entrypoint.sh /app/docker/entrypoint.sh

RUN chmod +x /app/docker/entrypoint.sh && mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3000 3100

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/v1/health >/dev/null || exit 1

ENTRYPOINT ["/app/docker/entrypoint.sh"]
CMD ["web"]
