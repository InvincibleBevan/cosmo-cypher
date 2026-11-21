FROM node:22-bookworm-slim
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.18.0 --activate
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY patches ./patches
RUN CI=1 pnpm install --frozen-lockfile
COPY . .
RUN pnpm build:bot
ENV NODE_ENV=production
ENV AUTH_STORE_FILE=/data/cosmo.session
ENV DATA_DIR=/data
ENV STATUS_DIR=/data/statuses
VOLUME ["/data"]
CMD ["node", "dist/bot/index.js"]
