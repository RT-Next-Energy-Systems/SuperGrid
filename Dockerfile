# SuperGrid 正式映像（ADR 0001）：一個映像同時提供 API、前端靜態檔與知識庫協作；worker 用同一個映像、不同指令。
# 由 GitHub Actions 建置為 linux/arm64（Raspberry Pi 5），Pi 只拉映像，不做建置。

FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci
COPY tsconfig.base.json ./
COPY apps ./apps
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev -w @supergrid/api --include-workspace-root=false

FROM node:24-alpine
# 版本資訊（伺服器狀態頁顯示）：由 .github/workflows/image.yml 以 build-arg 注入。
ARG SG_VERSION=dev
ARG SG_COMMIT=unknown
ARG SG_BUILT_AT=unknown
ENV SG_VERSION=$SG_VERSION     SG_COMMIT=$SG_COMMIT     SG_BUILT_AT=$SG_BUILT_AT     NODE_ENV=production \
    PORT=3000 \
    MIGRATE_ON_START=true \
    WEB_DIST=/app/web \
    DATA_DIR=/data
WORKDIR /app/api
# KiCad 元件庫以 kiutils（Python、GPL-3.0）解析，ADR 0038；固定版本，裝在獨立 venv。
RUN apk add --no-cache python3 \
    && python3 -m venv /opt/kiutils \
    && /opt/kiutils/bin/pip install --no-cache-dir kiutils==1.4.8
ENV PYTHON_BIN=/opt/kiutils/bin/python
COPY --from=deps /app/node_modules /app/node_modules
COPY --from=build /src/apps/api/package.json ./
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
COPY --from=build /src/apps/api/scripts ./scripts
COPY --from=build /src/apps/web/dist /app/web
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "dist/index.js"]
