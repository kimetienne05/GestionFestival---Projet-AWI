import { creerApp } from './app.js';
import { lireConfig } from './config.js';
import { appliquerMigrations } from './db/migrations.js';
import { creerPool } from './db/pool.js';
import { avecTransaction } from './db/transaction.js';

const config = lireConfig();
const pool = creerPool(config.DATABASE_URL);

// Avant d'écouter : le schéma doit être à jour. Une erreur ici arrête l'API (DAT section 5).
const appliquees = await appliquerMigrations((travail) => avecTransaction(pool, travail));
console.log(
  appliquees.length > 0
    ? `Migrations appliquées : ${appliquees.join(', ')}`
    : 'Base à jour : aucune migration à appliquer',
);

const app = creerApp({
  db: pool,
  secretJwt: config.JWT_SECRET,
  cookieSecurise: config.COOKIE_SECURE,
});

app.listen(config.PORT, () => {
  console.log(`API démarrée sur le port ${config.PORT}`);
});
