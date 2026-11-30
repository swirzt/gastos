#!/usr/bin/env bash
set -euo pipefail

# Deploy seguro por Pull desde GHCR (sin self-hosted runners ni puertos SSH/webhook abiertos).
# Uso:
#   ./deploy.sh          -> despliega la versión configurada en .env (o latest)
#   ./deploy.sh v0.1.0   -> despliega explícitamente el tag v0.1.0

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$SCRIPT_DIR"

ENV_FILE="$SCRIPT_DIR/.env"
COMPOSE_FILE="$SCRIPT_DIR/docker-compose.prod.yml"
BACKUP_DIR="$SCRIPT_DIR/backups"

if [[ ! -f "$ENV_FILE" ]]; then
  echo "ERROR: Falta $ENV_FILE."
  echo "Crealo desde .env.example y restringí permisos:"
  echo "  cp .env.example .env && chmod 600 .env"
  exit 1
fi

if grep -q "CHANGE_ME" "$ENV_FILE"; then
  echo "ERROR: Todavía hay valores CHANGE_ME en $ENV_FILE. Reemplazalos antes de desplegar."
  exit 1
fi

PERMS="$(stat -c '%a' "$ENV_FILE" 2>/dev/null || echo '')"
if [[ -n "$PERMS" && "$PERMS" != "600" ]]; then
  echo "AVISO: $ENV_FILE tiene permisos $PERMS (recomendado: chmod 600 .env)."
fi

# Cargar variables para backup y healthcheck
set -a
# shellcheck source=/dev/null
source "$ENV_FILE"
set +a

if [[ $# -ge 1 ]]; then
  export APP_VERSION="$1"
fi

echo "==> Desplegando gastos (versión: ${APP_VERSION:-latest})"

# 1. Backup automático de PostgreSQL antes de actualizar (si ya está corriendo)
if docker ps --format '{{.Names}}' | grep -qx 'gastos-db'; then
  mkdir -p "$BACKUP_DIR"
  TS="$(date -u +%Y%m%d-%H%M%S)"
  BACKUP_FILE="$BACKUP_DIR/gastos-${TS}.sql.gz"
  echo "==> Creando backup previo de PostgreSQL en $BACKUP_FILE"
  docker exec gastos-db pg_dump -U "${POSTGRES_USER}" "${POSTGRES_DB}" | gzip > "$BACKUP_FILE"
  chmod 600 "$BACKUP_FILE"
  # Conservar los últimos 14 backups
  ls -1t "$BACKUP_DIR"/gastos-*.sql.gz 2>/dev/null | tail -n +15 | xargs -r rm -f
fi

# 2. Pull de imágenes firmadas/publicadas en GHCR y recreate
echo "==> Descargando imágenes desde GHCR..."
docker compose -f "$COMPOSE_FILE" pull

echo "==> Levantando servicios..."
docker compose -f "$COMPOSE_FILE" up -d --remove-orphans

# 3. Verificación rápida de salud local
APP_PORT="${APP_PORT:-8085}"
echo "==> Verificando healthcheck en http://127.0.0.1:${APP_PORT}/api/health"
for i in {1..15}; do
  if curl -fsS "http://127.0.0.1:${APP_PORT}/api/health" >/dev/null 2>&1; then
    echo "OK: gastos-api y gastos-web respondiendo correctamente."
    exit 0
  fi
  sleep 2
done

echo "AVISO: El healthcheck no respondió todavía. Revisá los logs:"
echo "  docker compose -f docker-compose.prod.yml logs --tail=50"
exit 1
