# One container for the hosted demo: the backend serves the API and the built
# React app on the same address. Built by Cloud Build when deploy.ps1 runs
# (no Docker needed on your machine). See "Deploying to Cloud Run" in the README.

# Stage 1: build the frontend and the backend
FROM node:22-slim AS build
WORKDIR /app

# Install dependencies first, so unchanged dependencies are cached between builds
COPY backend/package.json backend/package-lock.json backend/
RUN npm ci --prefix backend
COPY frontend/package.json frontend/package-lock.json frontend/
RUN npm ci --prefix frontend

COPY backend backend
COPY frontend frontend
RUN npm run build --prefix frontend && npm run build --prefix backend

# Stage 2: only what's needed to run
FROM node:22-slim
ENV NODE_ENV=production
WORKDIR /app

COPY backend/package.json backend/package-lock.json backend/
RUN npm ci --prefix backend --omit=dev && npm cache clean --force

COPY --from=build /app/backend/dist backend/dist
COPY backend/database backend/database
COPY --from=build /app/frontend/dist frontend/dist

# Cloud Run sets PORT; the server reads it
USER node
CMD ["node", "backend/dist/server.js"]
