#!/usr/bin/env bash
# Plane deploy to the staging server (10.1.2.12). Step by step and
# pitfalls in .claude/DEPLOY.md; this script only runs that recipe.
#
# Usage (from the repository root, on the branch that will go up):
#   SSHPASS='<root password>' ./deploy-homolog.sh            # everything
#   SSHPASS='<root password>' ./deploy-homolog.sh up check   # only some steps
#
# Steps, in this order: backup sync deps packages web admin live images up migrate check
# The password ALWAYS comes from the environment (SSHPASS): never store the password in this file.
set -euo pipefail

HOST="${DEPLOY_HOST:-10.1.2.12}"
DIR="${DEPLOY_DIR:-/root/plane}"
ALL_STEPS=(backup sync deps packages web admin live images up migrate check)

# Without SSHPASS on the command line, the local file of whoever deploys is used (outside the
# repository, mode 600). The password never enters the repository.
DEPLOY_ENV="${DEPLOY_ENV:-$HOME/.config/plane/deploy.env}"
# shellcheck source=/dev/null
[ -n "${SSHPASS:-}" ] || [ ! -r "$DEPLOY_ENV" ] || . "$DEPLOY_ENV"
export SSHPASS
[ -n "${SSHPASS:-}" ] || { echo "Set SSHPASS to the root password of $HOST, or store SSHPASS='...' in $DEPLOY_ENV (chmod 600)." >&2; exit 1; }
command -v sshpass >/dev/null || { echo "Install sshpass." >&2; exit 1; }

SSH=(sshpass -e ssh -o StrictHostKeyChecking=no "root@$HOST")

# On the server, pnpm and node come from the root user (nvm), outside the PATH of non-interactive ssh.
remote() {
  "${SSH[@]}" "export PATH=/root/.local/share/pnpm/bin:\$(ls -d /root/.nvm/versions/node/*/bin | tail -1):\$PATH; cd $DIR && $1"
}

compose() { remote "docker compose -f docker-compose-local.yml $1"; }

step_backup() {
  remote 'mkdir -p /root/backups && T=$(date +%F-%H%M) && docker exec plane-plane-db pg_dump -U plane -d plane --clean --if-exists | gzip > /root/backups/plane-$T.sql.gz && cp .env /root/backups/env-$T.bak && docker run --rm -v plane_apimedia:/m -v /root/backups:/b alpine tar czf /b/media-$T.tgz -C /m . && ls -lh /root/backups/*-$T*'
}

# --delete removes from the server what disappeared from the repository; deploy-excludes.txt
# protects the .env files, the builds made there and the chat media.
step_sync() {
  rsync -az --delete --exclude-from=deploy-excludes.txt \
    -e "sshpass -e ssh -o StrictHostKeyChecking=no" ./ "root@$HOST:$DIR/"
  remote 'test ! -e apps/web/.env && test ! -e apps/admin/.env' \
    || { echo "apps/web/.env or apps/admin/.env reached the server: the bundle would point to localhost." >&2; exit 1; }
}

step_deps() { remote 'CI=true pnpm install --frozen-lockfile'; }

# web and admin read the dist of the workspace packages: without this step the build
# uses a stale dist and fails with "X is not exported by packages/utils/dist".
step_packages() { remote 'pnpm turbo run build --filter="web^..." --filter="admin^..." --filter="live^..."'; }

step_web() {
  remote 'VITE_LIVE_BASE_PATH=/live pnpm --filter web build'
  remote 'grep -q "VITE_LIVE_BASE_PATH:\"/live\"" apps/web/build/client/assets/*.js' \
    || { echo "The web bundle came out without VITE_LIVE_BASE_PATH=/live." >&2; exit 1; }
}

step_admin() {
  remote 'VITE_ADMIN_BASE_PATH=/god-mode pnpm --filter admin build'
  remote 'grep -q "\"/god-mode/assets/" apps/admin/build/client/index.html' \
    || { echo "The admin came out without the /god-mode base path (blank screen)." >&2; exit 1; }
}

# `pnpm deploy --prod` prunes the whole workspace node_modules: that is why it comes
# after web and admin, and the `pnpm install` right behind it is mandatory.
step_live() {
  remote 'pnpm turbo run build --filter=live && rm -rf apps/live/.deploy && pnpm --filter live deploy --legacy --prod apps/live/.deploy && CI=true pnpm install --frozen-lockfile'
}

# The migration images use the Dockerfiles of api-ts and chat, but are not
# rebuilt together with the services: without them, the importers run stale code.
step_images() {
  compose 'build api-ts chat-backend web admin live proxy chat-migrate'
}

step_up() { compose 'up -d api-ts chat-backend web admin live proxy'; }

step_migrate() {
  compose 'run --rm db-migrate'
  compose 'run --rm chat-migrate'
  compose 'run --rm seeder'
  # After the migrations, api-ts syncs the new actions into the roles at boot.
  compose 'restart api-ts chat-backend'
}

step_check() {
  local falhou=0
  for rota in / /api/v1/health/ /chat-api/health/ /live/health/ /god-mode/; do
    local codigo
    for _ in $(seq 1 20); do
      codigo=$(curl -s -o /dev/null -w "%{http_code}" "http://$HOST$rota" || true)
      [ "$codigo" = "200" ] && break
      sleep 3
    done
    echo "$rota -> $codigo"
    [ "$codigo" = "200" ] || falhou=1
  done
  local ws
  ws=$(curl -s -i -N --max-time 8 -H "Connection: Upgrade" -H "Upgrade: websocket" \
    -H "Sec-WebSocket-Version: 13" -H "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==" \
    "http://$HOST/live/collaboration?documentType=project_page" | head -1 | tr -d '\r' || true)
  echo "/live/collaboration -> $ws"
  [[ "$ws" == *101* ]] || falhou=1
  return $falhou
}

steps=("$@")
[ ${#steps[@]} -gt 0 ] || steps=("${ALL_STEPS[@]}")
for s in "${steps[@]}"; do
  declare -F "step_$s" >/dev/null || { echo "Unknown step: $s (use: ${ALL_STEPS[*]})" >&2; exit 1; }
  echo "==> $s"
  "step_$s"
done
echo "Deploy finished at http://$HOST"
