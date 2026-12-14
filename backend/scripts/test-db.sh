#!/usr/bin/env bash
# Local Postgres 16 for the backend test suite.
#   scripts/test-db.sh up    start container kindling-test-pg on 127.0.0.1:55439
#   scripts/test-db.sh down  remove the container
#   scripts/test-db.sh env   print export lines; use: eval "$(scripts/test-db.sh env)"
set -euo pipefail

NAME=kindling-test-pg
PORT=55439
BASE="postgresql+psycopg://kindling:test@127.0.0.1:${PORT}"

case "${1:-}" in
  up)
    if docker ps -a --format '{{.Names}}' | grep -qx "$NAME"; then
      docker start "$NAME" >/dev/null
    else
      docker run -d --name "$NAME" -p "127.0.0.1:${PORT}:5432" \
        -e POSTGRES_USER=kindling -e POSTGRES_PASSWORD=test -e POSTGRES_DB=kindling_test \
        postgres:16-alpine >/dev/null
    fi
    for _ in $(seq 1 60); do
      # -h 127.0.0.1 forces TCP: the image's init phase only listens on the socket.
      if docker exec "$NAME" pg_isready -h 127.0.0.1 -U kindling -d kindling_test >/dev/null 2>&1; then
        break
      fi
      sleep 1
    done
    docker exec "$NAME" pg_isready -h 127.0.0.1 -U kindling -d kindling_test >/dev/null
    for db in kindling_migr_test kindling_e2e_test; do
      exists=$(docker exec "$NAME" psql -U kindling -d kindling_test -tAc "select 1 from pg_database where datname = '$db'")
      if [ "$exists" != "1" ]; then
        docker exec "$NAME" psql -U kindling -d kindling_test -qc "create database $db" >/dev/null
      fi
    done
    echo "kindling-test-pg ready on 127.0.0.1:${PORT}"
    ;;
  down)
    docker rm -f "$NAME" >/dev/null 2>&1 || true
    echo "kindling-test-pg removed"
    ;;
  env)
    echo "export TEST_DATABASE_URL=${BASE}/kindling_test"
    echo "export TEST_MIGR_DATABASE_URL=${BASE}/kindling_migr_test"
    echo "export E2E_DATABASE_URL=${BASE}/kindling_e2e_test"
    ;;
  *)
    echo "usage: $0 up|down|env" >&2
    exit 2
    ;;
esac
