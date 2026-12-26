#!/bin/sh
set -eu

if [ "${MIGRATE_ON_BOOT:-true}" = "true" ]; then
  node /app/scripts/run-migrations.mjs
fi

exec "$@"
