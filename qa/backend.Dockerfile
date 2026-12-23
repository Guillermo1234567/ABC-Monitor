FROM node:24-bookworm-slim AS compilacion
WORKDIR /app
COPY backend/package*.json ./
RUN npm ci
COPY backend/tsconfig.json ./
COPY backend/src ./src
RUN npm run build && npm prune --omit=dev

FROM node:24-bookworm-slim
WORKDIR /app
COPY --from=compilacion /app/node_modules ./node_modules
COPY --from=compilacion /app/dist ./dist
COPY qa/iniciar-backend.cjs ./
USER node
CMD ["node", "iniciar-backend.cjs"]
