# syntax=docker/dockerfile:1
# Imatge del backoffice de Fisiorecuperación (SPA servida per nginx). Es construeix des de l'arrel del monorepo:
#   docker build -f apps/backoffice/Dockerfile .

FROM node:24-alpine AS build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@12.21.0
WORKDIR /repo
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY libs/shared/package.json libs/shared/
COPY apps/backoffice/package.json apps/backoffice/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@e-rehab/backoffice..."
COPY libs/shared libs/shared
COPY apps/backoffice apps/backoffice
RUN pnpm --filter @e-rehab/shared build && pnpm --filter @e-rehab/backoffice build

# nginx sense privilegis (usuari 101, port 8080, ADR-069).
FROM nginxinc/nginx-unprivileged:1.30-alpine AS runtime
# Origen de les URLs signades dels fitxers (bucket S3) per a la CSP. En producció, el del bucket.
ENV MEDIA_ORIGIN="https:"
COPY apps/backoffice/nginx/default.conf /etc/nginx/conf.d/default.conf
COPY apps/backoffice/nginx/security-headers.inc.template /etc/nginx/templates/security-headers.inc.template
COPY --from=build /repo/apps/backoffice/dist/backoffice/browser /usr/share/nginx/html
EXPOSE 8080
HEALTHCHECK --interval=10s --timeout=3s --start-period=10s --retries=5 \
  CMD wget -qO- http://127.0.0.1:8080/ > /dev/null || exit 1
