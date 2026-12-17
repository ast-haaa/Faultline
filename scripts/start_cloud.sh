#!/bin/sh
set -eu

export FAULTLINE_MODE="${FAULTLINE_MODE:-cloud}"
export FAULTLINE_HOST="${FAULTLINE_HOST:-0.0.0.0}"
LISTEN_PORT="${PORT:-${FAULTLINE_PORT:-8787}}"
export FAULTLINE_PORT="$LISTEN_PORT"

if [ "${FAULTLINE_RUN_MIGRATIONS_ON_START:-true}" = "true" ]; then
  MIGRATE_DB="${FAULTLINE_MIGRATION_DB_URL:-${FAULTLINE_DB_URL:-${DATABASE_URL:-}}}"
  case "$MIGRATE_DB" in
    postgresql://*|postgres://*|postgresql+psycopg://*)
      echo "[faultline] Verifying PostgreSQL schema migrations before boot..."
      faultline --db "$MIGRATE_DB" db migrate
      ;;
  esac
fi

exec faultline dashboard --host "$FAULTLINE_HOST" --port "$LISTEN_PORT"
