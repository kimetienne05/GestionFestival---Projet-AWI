# Base de donnees : PostgreSQL 18
FROM postgres:18-alpine

# Valeurs par defaut ; le mot de passe vient du .env via le compose
ENV POSTGRES_USER=festival \
    POSTGRES_DB=festival \
    TZ=Europe/Paris

# Le schema est cree par les migrations : en dev, par db/init.sh au premier demarrage (monte par le compose) ;
# a terme, par le lanceur de migrations de l'API (#67), seul mecanisme prevu en prod

EXPOSE 5432

HEALTHCHECK --interval=10s --timeout=5s --retries=5 --start-period=10s \
  CMD pg_isready -U "$POSTGRES_USER" -d "$POSTGRES_DB" || exit 1
