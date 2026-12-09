# syntax=docker/dockerfile:1
# Imatge de l'API de Fisiorecuperación. Es construeix des de l'arrel del monorepo:
#   docker build -f apps/api/Dockerfile .

FROM node:24-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN npm install -g pnpm@12.21.0
WORKDIR /repo

FROM base AS build
COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY libs/shared/package.json libs/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --ignore-scripts --filter "@e-rehab/api..."
COPY libs/shared libs/shared
COPY apps/api apps/api
# `prisma version` descarrega el schema engine (per a les migracions) a la sortida del deploy: el postinstall
# de @prisma/engines està denegat (ADR-010, ADR-014) i així el contenidor no descarrega res en arrencar.
RUN pnpm --filter @e-rehab/shared build \
  && pnpm --filter @e-rehab/api build \
  && pnpm --filter @e-rehab/api deploy --prod --ignore-scripts /out \
  && cd /out && PRISMA_HIDE_UPDATE_MESSAGE=1 node node_modules/prisma/build/index.js version

FROM node:24-alpine AS runtime
ENV NODE_ENV=production PRISMA_HIDE_UPDATE_MESSAGE=1
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=3s --start-period=20s --retries=5 \
  CMD wget -qO- http://127.0.0.1:3000/health > /dev/null || exit 1
# Aplica les migracions pendents i arrenca l'API.
CMD ["sh", "-c", "node node_modules/prisma/build/index.js migrate deploy && exec node dist/main.js"]
