#!/usr/bin/env bash
# Runs the backend checks in e2e/checks.mjs against a real panel: the checkout in .panel,
# served from a PHP container with a throwaway MariaDB next to it, with the built extension
# installed through `p:extension:install` the way an administrator installs it.
#
# Needs Docker, Node 22 and a built extension (`npm run build` in ptero-envs/). The panel
# checkout gets Composer's vendor/ directory and the installed extension; nothing else in it
# is changed, and its own .env, if it has one, is not used for the database.
#
#   e2e/run.sh            run everything, then remove the containers
#   E2E_KEEP=1 e2e/run.sh leave the panel running on http://127.0.0.1:$E2E_PORT afterwards
set -euo pipefail

ROOT=$(cd "$(dirname "$0")/.." && pwd)
PANEL=$(realpath "$ROOT/.panel")
PORT=${E2E_PORT:-8765}
IMAGE=ptero-envs-e2e-php
NETWORK=ptero-envs-e2e
DATABASE=ptero-envs-e2e-db
SERVER=ptero-envs-e2e-panel
FIXTURES=$(mktemp)

[ -f "$PANEL/artisan" ] || { echo "No panel checkout in .panel; see the README." >&2; exit 1; }

cleanup() {
    rm -f "$FIXTURES"
    if [ -z "${E2E_KEEP:-}" ]; then
        docker rm -f "$SERVER" "$DATABASE" > /dev/null 2>&1 || true
        docker network rm "$NETWORK" > /dev/null 2>&1 || true
    fi
}
trap cleanup EXIT

# The panel's configuration. No Wings runs here, so calls to it are given up on quickly.
CONFIG=(
    -e HOME=/tmp
    -e APP_ENV=local -e APP_DEBUG=true -e APP_TIMEZONE=UTC -e APP_ENVIRONMENT_ONLY=true
    -e APP_KEY=base64:c2VjcmV0LWtleS1mb3ItZTJlLXRlc3RpbmctMTIzNDU=
    -e "APP_URL=http://127.0.0.1:$PORT"
    -e DB_CONNECTION=mysql -e "DB_HOST=$DATABASE" -e DB_PORT=3306 -e DB_DATABASE=panel -e DB_USERNAME=root -e DB_PASSWORD=
    -e CACHE_STORE=file -e SESSION_DRIVER=file -e QUEUE_CONNECTION=sync -e MAIL_MAILER=array
    -e HASHIDS_SALT=e2e -e RECAPTCHA_ENABLED=false
    -e GUZZLE_CONNECT_TIMEOUT=1 -e GUZZLE_TIMEOUT=2
)
MOUNTS=(-v "$PANEL":/app -v "$ROOT/out":/package:ro -v "$ROOT/e2e":/e2e:ro -w /app)
panel() { docker run --rm --network "$NETWORK" --user "$(id -u):$(id -g)" "${CONFIG[@]}" "${MOUNTS[@]}" "$IMAGE" "$@"; }

echo "==> Packaging the extension"
node "$ROOT/scripts/package.mjs" "$ROOT/ptero-envs" "$ROOT/out"

echo "==> Building the PHP image"
docker build -q -t "$IMAGE" "$ROOT/e2e" > /dev/null

echo "==> Starting the database"
docker rm -f "$SERVER" "$DATABASE" > /dev/null 2>&1 || true
docker network create "$NETWORK" > /dev/null 2>&1 || true
docker run -d --name "$DATABASE" --network "$NETWORK" -e MARIADB_ALLOW_EMPTY_ROOT_PASSWORD=1 -e MARIADB_DATABASE=panel mariadb:11 > /dev/null
for _ in $(seq 60); do
    docker exec "$DATABASE" mariadb -uroot -e 'select 1' panel > /dev/null 2>&1 && break
    sleep 1
done
docker exec "$DATABASE" mariadb -uroot -e 'select 1' panel > /dev/null

echo "==> Preparing the panel"
panel composer install --no-interaction --no-progress --prefer-dist --quiet
panel php artisan optimize:clear --quiet
panel php artisan migrate --seed --force --quiet

echo "==> Checking and installing the extension"
panel sh -c 'find /package/ptero-envs -name "*.php" -print0 | xargs -0 -n1 php -l > /dev/null'
panel php artisan p:extension:doctor /package/ptero-envs
panel php artisan p:extension:install /package/ptero-envs --enable --replace

echo "==> Starting the panel"
docker run -d --name "$SERVER" --network "$NETWORK" --user "$(id -u):$(id -g)" "${CONFIG[@]}" "${MOUNTS[@]}" \
    -e PHP_CLI_SERVER_WORKERS=8 -p "127.0.0.1:$PORT:$PORT" "$IMAGE" php artisan serve --host 0.0.0.0 --port "$PORT" > /dev/null
for _ in $(seq 30); do
    [ "$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:$PORT/auth/login" || true)" = 200 ] && break
    sleep 1
done

panel php /e2e/fixtures.php > "$FIXTURES"

echo "==> Running the checks"
PANEL_URL="http://127.0.0.1:$PORT" PANEL_CONTAINER="$SERVER" FIXTURES="$FIXTURES" node --test "$ROOT/e2e/checks.mjs"

if [ -n "${E2E_KEEP:-}" ]; then
    # The checks end by deleting their server, so a kept panel gets a fresh one to look at.
    panel php /e2e/fixtures.php > "$ROOT/out/fixtures.json"
    echo "The panel stays up on http://127.0.0.1:$PORT. Accounts and tokens are in out/fixtures.json."
    echo "Remove it with: docker rm -f $SERVER $DATABASE && docker network rm $NETWORK"
fi
