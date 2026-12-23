-- db/seed/comptes-demo.sql
-- COMPTES DE DEMONSTRATION, pour le developpement seulement : jamais en production.
-- Un compte par role, pour tester les droits (annexe C du DAT). Mot de passe commun : demo-festival-2027
-- Le hache bcrypt (cout 12, comme l'API) est calcule par l'extension pgcrypto de PostgreSQL.
--   docker cp db/seed/comptes-demo.sql pg-dev:/tmp/
--   docker exec pg-dev psql -U postgres -d festival -v ON_ERROR_STOP=1 -1 -f /tmp/comptes-demo.sql

CREATE EXTENSION IF NOT EXISTS pgcrypto;

INSERT INTO utilisateur (login, mot_de_passe_hash, niveau, est_tresorier)
SELECT c.login, crypt('demo-festival-2027', gen_salt('bf', 12)), c.niveau, c.tresorier
  FROM (VALUES
    ('claire.commerciale', 4, FALSE),
    ('gaelle.plan',        3, FALSE),
    ('jules.jeux',         2, FALSE),
    ('marie.membre',       1, FALSE),
    ('paul.tresorier',     1, TRUE)
  ) AS c(login, niveau, tresorier)
ON CONFLICT (login) DO NOTHING;
