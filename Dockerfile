# syntax=docker/dockerfile:1.7
# Hirex: one image that serves the API and the built front end.
# Multi-stage: build the SPA with dev dependencies, ship only production dependencies.

ARG NODE_VERSION=24

# ---------------------------------------------------------------- deps (cached on the lockfile)
FROM node:${NODE_VERSION}-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --no-audit --no-fund

# ---------------------------------------------------------------- build the SPA
FROM deps AS build
COPY . .
# same-origin API calls inside the container (nginx/Express serve both)
ENV VITE_API_BASE_URL=""
RUN npm run build

# ---------------------------------------------------------------- production node_modules only
FROM node:${NODE_VERSION}-alpine AS prod-deps
WORKDIR /app
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --no-audit --no-fund --ignore-scripts

# ---------------------------------------------------------------- runtime
FROM node:${NODE_VERSION}-alpine AS runtime
LABEL org.opencontainers.image.title="hirex" \
      org.opencontainers.image.description="Hirex proctored assessment platform (API + web)"
RUN apk add --no-cache tini
WORKDIR /app
ENV NODE_ENV=production \
    PORT=8787 \
    SERVE_STATIC=true \
    # scrypt password hashing and zlib run on the libuv pool: give bursts of logins room
    UV_THREADPOOL_SIZE=16 \
    NODE_OPTIONS="--max-old-space-size=768 --enable-source-maps"
COPY --from=prod-deps --chown=node:node /app/node_modules ./node_modules
COPY --chown=node:node package.json ./
COPY --chown=node:node server ./server
COPY --from=build --chown=node:node /app/dist ./dist
USER node
EXPOSE 8787
HEALTHCHECK --interval=15s --timeout=4s --start-period=25s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8787/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# tini forwards SIGTERM so the API drains in-flight requests before exiting
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "server/local.js"]
