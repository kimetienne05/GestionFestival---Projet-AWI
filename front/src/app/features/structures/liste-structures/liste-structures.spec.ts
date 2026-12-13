import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Niveau, Structure } from '../../../core/models/api.types';
import { SessionService } from '../../../core/services/session.service';
import { ListeStructures } from './liste-structures';

function structure(id: number, nom: string, champs: Partial<Structure> = {}): Structure {
  return {
    id,
    nom,
    email: null,
    telephone: null,
    adresse: null,
    ville: null,
    pays: null,
    logoUrl: null,
    estEditeur: false,
    estDistributeur: false,
    estExposant: false,
    estAssociation: false,
    clientDouteux: false,
    ...champs,
  };
}

const STRUCTURES = [
  structure(1, 'Repos Production', { ville: 'Bruxelles', estEditeur: true }),
  structure(2, 'Asmodee', { ville: 'Guyancourt', estEditeur: true, estExposant: true }),
  structure(3, 'Écusson', { ville: 'Montpellier', estExposant: true, clientDouteux: true }),
  structure(4, 'Blackrock', { estDistributeur: true }),
];

async function creerPage(niveau: Niveau = 4) {
  TestBed.configureTestingModule({
    imports: [ListeStructures],
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(SessionService).restaurer().subscribe();
  http.expectOne('/api/v1/auth/moi').flush({ id: 1, login: 'claire', niveau, tresorier: false });
  const fixture = TestBed.createComponent(ListeStructures);
  http.expectOne('/api/v1/structures?taille=500').flush({ elements: STRUCTURES, total: 4 });
  await fixture.whenStable();
  const page = fixture.componentInstance;
  const ids = () => page['structuresAffichees']().map((s) => s.id);
  const texte = () => (fixture.nativeElement as HTMLElement).textContent ?? '';
  return { fixture, page, ids, texte };
}

describe('ListeStructures', () => {
  it('trie par nom, sans tenir compte des accents', async () => {
    const { ids } = await creerPage();
    expect(ids()).toEqual([2, 4, 3, 1]);
  });

  it('inverse le tri et met les structures sans ville à la fin', async () => {
    const { page, ids } = await creerPage();
    page['trierPar']('ville');
    expect(ids()).toEqual([1, 2, 3, 4]);
    page['trierPar']('ville');
    expect(ids()).toEqual([3, 2, 1, 4]);
  });

  it('garde les structures qui ont l’un des rôles cochés', async () => {
    const { page, ids } = await creerPage();
    page['basculerRole']('exposant');
    expect(ids()).toEqual([2, 3]);
    page['basculerRole']('distributeur');
    expect(ids()).toEqual([2, 4, 3]);
  });

  it('cherche dans le nom et la ville, sans accents', async () => {
    const { page, ids } = await creerPage();
    page['recherche'].set('ecusson');
    expect(ids()).toEqual([3]);
    page['recherche'].set('bruxelles');
    expect(ids()).toEqual([1]);
  });

  it('affiche « Client douteux » et le bouton de création au commercial', async () => {
    const { texte } = await creerPage(4);
    expect(texte()).toContain('Client douteux');
    expect(texte()).toContain('Nouvelle structure');
  });

  it('n’affiche pas le bouton de création au membre', async () => {
    const { texte } = await creerPage(1);
    expect(texte()).not.toContain('Nouvelle structure');
  });
});
