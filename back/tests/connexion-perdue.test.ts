/**
 * Perte de la base (#93) : l'API doit rester debout, répondre 503, et rendre des connexions saines.
 * Sans PostgreSQL : on émet nous-mêmes les événements « error » que le pilote émet quand la base s'arrête.
 */

import { EventEmitter } from 'node:events';
import net from 'node:net';
import type pg from 'pg';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { creerApp } from '../src/app.js';
import { creerPool } from '../src/db/pool.js';
import { avecTransaction } from '../src/db/transaction.js';

const SECRET = 'secret-de-test-suffisamment-long-pour-hs256';

afterEach(() => vi.restoreAllMocks());

describe('Pool de connexions', () => {
  it('note la perte d’une connexion en réserve au lieu d’arrêter l’API', () => {
    const journal = vi.spyOn(console, 'error').mockImplementation(() => {});
    const pool = creerPool('postgres://localhost/inutilise');

    // Sans écouteur, emit('error') lève l'erreur, et Node.js s'arrête
    expect(() => pool.emit('error', new Error('base arrêtée'), {} as pg.PoolClient)).not.toThrow();
    expect(journal).toHaveBeenCalledWith(expect.any(String), 'base arrêtée');
  });

  it('répond 503 sur /sante en moins de 3 s quand la base ne répond pas', async () => {
    // Un serveur qui accepte la connexion mais ne répond jamais
    const prises: net.Socket[] = [];
    const muet = net.createServer((prise) => {
      prise.on('error', () => {});
      prises.push(prise);
    });
    await new Promise<void>((pret) => muet.listen(0, '127.0.0.1', pret));
    const { port } = muet.address() as net.AddressInfo;
    const pool = creerPool(`postgres://test:test@127.0.0.1:${port}/test`);
    const app = creerApp({ db: pool, secretJwt: SECRET, cookieSecurise: false });

    const debut = Date.now();
    const reponse = await request(app).get('/api/v1/sante');

    expect(reponse.status).toBe(503);
    expect(Date.now() - debut).toBeLessThan(3_000);
    await pool.end();
    prises.forEach((prise) => prise.destroy());
    muet.close();
  });
});

describe('Transaction', () => {
  /** Fausse connexion : `requete` décide de ce que fait chaque instruction SQL. */
  function fausseConnexion(requete: (sql: string) => Promise<unknown>) {
    const client = Object.assign(new EventEmitter(), { query: vi.fn(requete), release: vi.fn() });
    const pool = { connect: async () => client } as unknown as pg.Pool;
    return { client, pool };
  }

  it('survit à la perte de la base et retire la connexion du pool', async () => {
    const perte = new Error('connexion fermée');
    let morte = false;
    const { client, pool } = fausseConnexion(async () => {
      if (morte) throw new Error('connexion inutilisable');
    });

    const essai = avecTransaction(pool, async () => {
      morte = true;
      client.emit('error', perte);
      throw new Error('écriture impossible');
    });

    // L'erreur d'origine remonte, pas celle du ROLLBACK
    await expect(essai).rejects.toThrow('écriture impossible');
    expect(client.release).toHaveBeenCalledWith(expect.any(Error));
  });

  it('garde la connexion après un ROLLBACK normal, sans y laisser d’écouteur', async () => {
    const { client, pool } = fausseConnexion(async () => undefined);

    await expect(
      avecTransaction(pool, async () => {
        throw new Error('règle métier');
      }),
    ).rejects.toThrow('règle métier');

    expect(client.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(client.release).toHaveBeenCalledWith(undefined);
    expect(client.listenerCount('error')).toBe(0);
  });
});
