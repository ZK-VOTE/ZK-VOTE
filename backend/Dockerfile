# zkvote-backend — hardened multi-stage build.
# Built ON the box from /opt/apps/zkvote/backend. Frontend is on Pages.
#
# Known limitation (#507): this build is pinned (package-lock.json / Cargo.lock)
# but not yet SLSA-provenance-attested or independently verified reproducible —
# that needs a dedicated CI pipeline (sigstore signing, SBOM generation/attestation,
# a from-scratch rebuild-and-diff check), which is out of scope for a single PR.

# ---- builder ----
# Pinned to Node 24 to match package.json engines + .nvmrc (#599, #1078). Mixing
# Node 22 build layers with a Node 24 runtime breaks the better-sqlite3 /
# sharp native ABI (better_sqlite3.node compiled for the wrong NODE_MODULE_VERSION).
FROM node:24-bookworm-slim AS builder
# python3 + build-essential: required to rebuild better-sqlite3/sharp from
# source for the exact Node 24 ABI. Discarded with the builder stage either way.
RUN apt-get update && apt-get install -y --no-install-recommends python3 build-essential \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package*.json ./
RUN npm ci
# Rebuild native modules for the Node 24 ABI even when the layer cache holds
# Node 20-compiled artifacts.
RUN npm rebuild better-sqlite3 --build-from-source && npm rebuild sharp --build-from-source || true
COPY . .
RUN npm run build
# prune dev dependencies (native modules already compiled in npm ci above)
RUN npm prune --omit=dev
# Smoke test the native ABI before shipping the layer: fails the build instead
# of degrading /health at runtime on Fly.
RUN node -e "require('better-sqlite3'); console.log('better-sqlite3 ABI ok:', process.versions.modules)"

# ---- runner ----
FROM node:24-bookworm-slim AS runner
ENV NODE_ENV=production PORT=8080
WORKDIR /app
COPY --from=builder --chown=node:node /app /app
# SQLite data dir — owned by the non-root runtime user; mounted as a volume
RUN mkdir -p /app/data && chown node:node /app/data
USER node
EXPOSE 8080
CMD ["sh", "-c", "node dist/migrations/run.js && node dist/index.js"]
