---
paths:
  - "docker-compose*.yml"
  - "**/Dockerfile"
  - "**/.dockerignore"
  - "**/nginx.conf"
  - "**/proxy.conf.json"
  - ".gitlab-ci.yml"
  - ".env.example"
---

# Docker, CI/CD et déploiement

Références : DAT sections 7 et 8, figures 5 et 6, ADR-010. Responsable du déploiement : Mathieu Marty (DAT, tableau 1).

## Deux environnements

| | `docker-compose.yml` (développement) | `docker-compose.prod.yml` (production) |
|---|---|---|
| Images | construites localement, étape `dev` des Dockerfiles | images du registre GitLab, étiquetées par le SHA court |
| Code | monté en volume (rechargement à chaud) | copié dans l'image |
| Ports publiés | 4200, 3000, 5432, sur `127.0.0.1` uniquement | seulement le port HTTPS du front |

- Les conteneurs communiquent par le réseau interne `festival_net`, par le nom du service (`db:5432`, `api:3000`).
- Volumes : `pgdata` (base), `regles` (PDF des règles), `certs` (certificat TLS, prod).
- Dockerfiles multi-étapes (`base`, `dev`, `build`, `prod`) ; en prod, l'API tourne sous l'utilisateur `node`, jamais root.
- Versions : `node:24-alpine`, `postgres:18-alpine`, `nginx:1.27-alpine`.

## Secrets

- Aucun secret dans Git : seul `.env.example` est versionné, avec des valeurs d'exemple commentées.
- Jamais de valeur par défaut pour un secret dans un compose : `${VAR:?message}` (Docker refuse de démarrer si la variable manque), pas `${VAR:-valeur}`.
- Noms des variables, les mêmes partout (compose, CI, `.env.example`) : `PORT`, `DATABASE_URL`, `JWT_SECRET`, `COOKIE_SECURE` pour l'API ; `POSTGRES_PASSWORD` pour la base.
- En prod, les secrets sont des variables GitLab protégées et masquées (`SSH_KEY`, `SSH_KNOWN_HOSTS`, `JWT_SECRET`, `POSTGRES_PASSWORD`), avec le jeton `gitlab-deploy-token` (lecture du registre),, écrites dans le `.env` de la VM par le job `deploy`.

## Pipeline (`.gitlab-ci.yml`)

- Toute branche et merge request : `lint` (ESLint, Prettier, `tsc --noEmit`) puis `test` (sur un PostgreSQL du pipeline).
- `main` seulement : `build` (images poussées dans le registre, étiquette = SHA court) puis `deploy` (bouton manuel tant que le HTTPS n'est pas prêt ; SSH, `pull`, `up -d`), qui échoue si `GET /api/v1/sante` ne répond pas 200 en 60 s.
- Le réseau de l'école bloque les runners partagés vers la VM (testé le 31/12/2026) : `deploy` tourne sur notre runner `vm-festival` (tag `vm`), le conteneur `gitlab-runner` de la VM. Il n'accepte que les jobs des branches protégées.
- Job manuel `rollback` avec `TAG=<sha précédent>`.
- Un échec arrête le pipeline : rien n'est déployé.

## VM (162.38.111.31)

- Docker **rootless** (29, Debian 13) sous le compte `mathieu.marty`, avec linger activé ; pas de sudo. Contexte CLI `rootless`, socket `/run/user/1002/docker.sock`.
- Les ports inférieurs à 1024 ne sont pas publiables (`ip_unprivileged_port_start` = 1024) : HTTPS sur **8443**, vérifié le 15/12/2026.
- HTTPS terminé par nginx dans le conteneur front ; Let's Encrypt impossible (VM joignable seulement depuis Polytech ou le VPN) : certificat auto-signé (#74).
- Sauvegarde : `pg_dump` chaque nuit et archive du volume `regles`, gardés 14 jours ; restauration avec `pg_restore`, à tester avant la soutenance (#73).
- Journaux : `docker compose logs`, rotation `json-file`, journaux d'accès nginx.
