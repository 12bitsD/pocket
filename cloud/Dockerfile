FROM node:22-bookworm-slim AS notes-web

WORKDIR /repo

COPY package.json package-lock.json ./
COPY apps/notes/package.json ./apps/notes/package.json
COPY apps/calendar/package.json ./apps/calendar/package.json
COPY packages/agent-core/package.json ./packages/agent-core/package.json
RUN npm ci --workspace @pocket/notes

COPY packages/design-system ./packages/design-system
COPY apps/notes ./apps/notes
RUN npm --workspace @pocket/notes run build

FROM ghcr.io/astral-sh/uv:python3.12-bookworm-slim

WORKDIR /app/cloud

COPY cloud/pyproject.toml cloud/uv.lock ./
RUN uv sync --frozen --no-dev --no-install-project

COPY cloud/src ./src
COPY cloud/migrations ./migrations
COPY --from=notes-web /repo/apps/notes/dist ./web/notes
RUN uv sync --frozen --no-dev

EXPOSE 8787
CMD ["uv", "run", "--no-sync", "pocket-cloud", "serve"]
