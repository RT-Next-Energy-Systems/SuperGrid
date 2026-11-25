# SuperGrid 正式映像（ADR 0001）：一個映像同時提供 API、前端靜態檔與知識庫協作；worker 用同一個映像、不同指令。
# 由 GitHub Actions 建置為 linux/arm64（Raspberry Pi 5），Pi 只拉映像，不做建置。

FROM node:24-alpine AS build
WORKDIR /src
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/api/vendor apps/api/vendor
COPY apps/web/package.json apps/web/
RUN npm ci
COPY tsconfig.base.json ./
COPY apps ./apps
RUN npm run build

FROM node:24-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/api/vendor apps/api/vendor
COPY apps/web/package.json apps/web/
RUN npm ci --omit=dev -w @supergrid/api --include-workspace-root=false

FROM node:24-alpine
# 版本資訊（伺服器狀態頁顯示）：由 .github/workflows/image.yml 以 build-arg 注入。
ARG SG_VERSION=dev
ARG SG_COMMIT=unknown
ARG SG_BUILT_AT=unknown
# NODE_OPTIONS：Pi 上的 Node 依主機的 4GB（不是容器的 mem_limit）決定 heap，新生代可以長到 128MB；
# api 與 worker 存活的 heap 只有約 30MB。上限 16MB（新生代 32MB）：Pi 實測主機記憶體少約 170MB、工作耗時不變
# （NFR-6，v0.5.19～v0.5.21 的量測見 docs/operations/memory.md）。
ENV SG_VERSION=$SG_VERSION     SG_COMMIT=$SG_COMMIT     SG_BUILT_AT=$SG_BUILT_AT     NODE_ENV=production \
    NODE_OPTIONS=--max-semi-space-size=16 \
    PORT=3000 \
    MIGRATE_ON_START=true \
    WEB_DIST=/app/web \
    DATA_DIR=/data
WORKDIR /app/api
COPY --from=deps /app/node_modules /app/node_modules
# kicadts 以 file: 相依隨 repo 附帶（ADR 0039），node_modules/kicadts 是指向這裡的連結。
COPY --from=deps /app/apps/api/vendor /app/apps/api/vendor
COPY --from=build /src/apps/api/package.json ./
COPY --from=build /src/apps/api/dist ./dist
COPY --from=build /src/apps/api/drizzle ./drizzle
COPY --from=build /src/apps/web/dist /app/web
RUN mkdir -p /data && chown node:node /data
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s CMD wget -qO- http://127.0.0.1:3000/api/health || exit 1
CMD ["node", "dist/index.js"]
