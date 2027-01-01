#!/usr/bin/env bash
# ensaiar-restauracao.sh — prova que um backup restaura, num MySQL descartável e sem rede.
# Não toca no banco real: cria um container, restaura, conta as linhas e apaga tudo.
#
# Uso, na VPS: sudo bash ensaiar-restauracao.sh <projeto>/backups/<arquivo>.sql.gz

set -Eeuo pipefail

backup="${1:?uso: ensaiar-restauracao.sh <backup.sql.gz>}"
gzip -t "$backup"

id="$(docker run -d --network none --memory 768m --cpus 0.5 \
  -e MYSQL_ALLOW_EMPTY_PASSWORD=yes -e MYSQL_DATABASE=ensaio mysql:8.4)"
# -v leva junto o volume com os dados restaurados.
trap 'docker rm -f -v "$id" >/dev/null' EXIT

# Por TCP só responde o servidor definitivo, não o temporário da inicialização.
for ((i = 0; i < 90; i++)); do
  docker exec "$id" mysqladmin ping -h 127.0.0.1 --silent >/dev/null 2>&1 && break
  sleep 2
done

gzip -dc "$backup" | docker exec -i "$id" mysql ensaio

consultar() { docker exec "$id" mysql -N ensaio -e "$1"; }
migrations="$(consultar 'SELECT COUNT(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL')"
[[ "$migrations" -gt 0 ]] || { echo "ensaio: backup sem migrations aplicadas" >&2; exit 1; }

echo "ensaio: backup restaurado, $migrations migrations. Compare as linhas com o sistema:"
for tabela in usuarios clientes produtos compras projetos despesas receitas; do
  echo "  $tabela: $(consultar "SELECT COUNT(*) FROM $tabela")"
done
