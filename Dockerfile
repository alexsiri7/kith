# Docker Hub's node:24-slim multi-arch index, pinned by digest; refresh with docker buildx imagetools inspect node:24-slim.
FROM node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS build
ENV CI=true
RUN npm install -g pnpm@12.8.1
WORKDIR /app
COPY . .
RUN pnpm install --frozen-lockfile
RUN pnpm build
RUN rm -rf node_modules packages/*/node_modules \
  && pnpm install --prod --frozen-lockfile --offline

FROM node:24-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8
ENV NODE_ENV=production
WORKDIR /app
COPY --from=build /app/package.json ./
COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/packages/engine/package.json ./packages/engine/
COPY --from=build /app/packages/engine/dist ./packages/engine/dist
COPY --from=build /app/packages/engine/node_modules ./packages/engine/node_modules
COPY --from=build /app/packages/content/package.json ./packages/content/
COPY --from=build /app/packages/content/dist ./packages/content/dist
COPY --from=build /app/packages/content/node_modules ./packages/content/node_modules
COPY --from=build /app/packages/cortex/package.json ./packages/cortex/
COPY --from=build /app/packages/cortex/dist ./packages/cortex/dist
COPY --from=build /app/packages/server/package.json ./packages/server/
COPY --from=build /app/packages/server/dist ./packages/server/dist
COPY --from=build /app/packages/server/node_modules ./packages/server/node_modules
COPY --from=build /app/packages/server/certs ./packages/server/certs
COPY --from=build /app/packages/client/dist ./packages/client/dist
COPY --from=build /app/prototype/dist ./prototype/dist
USER node
EXPOSE 3000
CMD ["node", "packages/server/dist/main.js"]
