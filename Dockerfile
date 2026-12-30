# syntax=docker/dockerfile:1

# ==================== Stage 1: Build frontend ====================
FROM node:20-alpine AS frontend-builder
WORKDIR /app/frontend

COPY frontend/package*.json ./
RUN npm install --no-audit --no-fund

COPY frontend/ ./
RUN npm run build

# ==================== Stage 2: Install backend deps ====================
FROM node:20-alpine AS backend-builder
WORKDIR /app/backend

COPY backend/package*.json ./
RUN npm install --omit=dev --no-audit --no-fund

COPY backend/ ./

# ==================== Stage 3: Runtime image ====================
FROM node:20-alpine AS runtime
WORKDIR /app

RUN apk add --no-cache dumb-init

ENV NODE_ENV=production
ENV PORT=3000

COPY --from=backend-builder /app/backend ./backend
COPY --from=frontend-builder /app/frontend/dist ./backend/public
COPY templates ./templates
COPY rules ./rules

RUN mkdir -p /app/configs /app/.backups /app/.data && chown -R node:node /app

USER node
EXPOSE 3000
ENTRYPOINT ["dumb-init", "--"]
CMD ["node", "backend/server.js"]
