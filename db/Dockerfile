# Base de donnees : PostgreSQL 18
FROM postgres:18-alpine

# Valeurs par defaut ; le mot de passe vient du .env via le compose
ENV POSTGRES_USER=festival \
    POSTGRES_DB=festival \
    TZ=Europe/Paris

# Le schema est cree par les migrations (db/migrations), que l'API applique a son demarrage (#67)

EXPOSE 5432

HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=10s \
  CMD pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" || exit 1
