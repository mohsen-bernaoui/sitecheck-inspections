FROM node:24-slim AS build
# CPU only: the runtime would otherwise download GPU libraries on Linux.
ENV ONNXRUNTIME_NODE_INSTALL=skip
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci
COPY tsconfig.json ./
COPY src src
RUN npx tsc && npm prune --omit=dev
# The image only runs on Linux: drop the macOS and Windows copies of the runtime.
RUN rm -rf node_modules/onnxruntime-node/bin/napi-v*/darwin node_modules/onnxruntime-node/bin/napi-v*/win32

FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production MODEL_DIR=/app/models
COPY package.json ./
COPY --from=build /app/node_modules node_modules
COPY --from=build /app/dist dist
COPY src/db/schema.sql src/db/schema.sql
# The model is fetched while building, so the running container needs no internet access.
RUN node -e "import('./dist/src/suggest/embedder.js').then(m => m.embed('warm up'))"
USER node
EXPOSE 8600
CMD ["node", "dist/src/main.js"]
