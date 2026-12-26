# The dashboard and its data agent, for ECS Fargate (linux/arm64).
# Node 24 runs Next (the agent's harness uses node:sqlite); Bun runs the agent's helias CLI.
# Debian slim, not Alpine: DuckDB's native binding needs glibc.
FROM oven/bun:1.4.3-debian AS bun

FROM node:24-bookworm-slim AS build
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM node:24-bookworm-slim
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000 NEXT_TELEMETRY_DISABLED=1
# Not output: standalone. The agent's packages are server externals and agent/ runs from source.
COPY --from=build /app/package.json /app/next.config.ts ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/.next ./.next
COPY --from=build /app/public ./public
COPY --from=build /app/agent ./agent
COPY --from=build /app/src/lib/athena-client.ts ./src/lib/athena-client.ts
RUN mkdir .agent && chown node:node .agent
USER node
EXPOSE 3000
# Warm the agent's lake snapshot in the background (its result goes to the log), so the first
# question doesn't wait on it.
CMD ["sh", "-c", "(bun agent/helias.ts sync --json 2>&1 | sed 's/^/helias sync: /' &) ; exec node_modules/.bin/next start"]
