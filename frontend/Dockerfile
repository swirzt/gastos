FROM node:24-alpine AS build
WORKDIR /app
ARG APP_VERSION=dev
ARG APP_COMMIT=local
ARG APP_BUILT_AT=""
RUN npm install -g pnpm@12.23.0
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile
COPY . .
RUN APP_VERSION="$APP_VERSION" APP_COMMIT="$APP_COMMIT" APP_BUILT_AT="$APP_BUILT_AT" node scripts/write-version.mjs \
  && pnpm run build

# Imagen Nginx sin privilegios de root (escucha en 8080)
FROM nginxinc/nginx-unprivileged:1.27-alpine AS runtime
COPY --from=build /app/dist/frontend/browser /usr/share/nginx/html
EXPOSE 8080
