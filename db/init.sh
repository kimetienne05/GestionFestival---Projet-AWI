#!/bin/sh
# Développement uniquement : création de la base au premier « docker compose up ».
# PostgreSQL exécute ce script seulement si le volume pgdata est vide ; sur une base existante, il ne fait rien.
# Charge les migrations puis les données de démonstration, dans l'ordre, chaque fichier dans une transaction.
# En attendant le lanceur de migrations de l'API (#67, DAT section 5) : une nouvelle migration
# demande « docker compose down -v » (efface la base de dev) ou un lancement à la main.
set -e
for fichier in /migrations/*.sql /seed/*.sql; do
  echo "Chargement de $fichier"
  psql -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" -1 -f "$fichier"
done
