#!/bin/sh
set -eu

if [ "${MIGRATE_ON_BOOT:-true}" = "true" ]; then
  node /app/scripts/run-migrations.mjs
fi

if [ "${1:-}" = "web" ] && [ "${SEED_UTHMANI_ON_BOOT:-false}" = "true" ]; then
  node /app/scripts/seed-uthmani.mjs
fi

if [ "${1:-}" = "web" ]; then
  shift
  if [ -f /app/apps/web/.next/standalone/apps/web/server.js ]; then
    exec node /app/apps/web/.next/standalone/apps/web/server.js "$@"
  fi
  if [ -f /app/apps/web/.next/standalone/server.js ]; then
    exec node /app/apps/web/.next/standalone/server.js "$@"
  fi
  echo "[qke-entrypoint] Next.js standalone server.js was not found." >&2
  exit 1
fi

exec "$@"
