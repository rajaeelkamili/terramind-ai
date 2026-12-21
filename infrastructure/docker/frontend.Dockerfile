# Build the React app, serve it with nginx (which also proxies /api to the backend). Context: repository root.
FROM node:24-alpine AS build
WORKDIR /web
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npm run build

# nginx-unprivileged runs as user 101 and listens on 8080: no root inside the container.
FROM nginxinc/nginx-unprivileged:1.29-alpine
# Install the Alpine security fixes published since the base image was built, then go back to user 101.
USER root
RUN apk upgrade --no-cache
USER 101
COPY infrastructure/docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /web/dist /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=20s --timeout=3s CMD wget -qO- http://127.0.0.1:8080/healthz || exit 1
