import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { OeilMotDePasse } from './oeil-mot-de-passe';

@Component({
  imports: [OeilMotDePasse],
  template: `
    <input id="secret" [type]="oeil.type()" />
    <app-oeil-mot-de-passe #oeil champ="secret" nom="le nouveau mot de passe" />
  `,
})
class Hote {}

describe('OeilMotDePasse', () => {
  it('affiche puis masque la saisie, sans la perdre', async () => {
    const fixture = TestBed.createComponent(Hote);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const champ = element.querySelector('input')!;
    const bouton = element.querySelector('button')!;
    champ.value = 'saisie';

    expect(champ.type).toBe('password');
    expect(bouton.type).toBe('button');
    expect(bouton.getAttribute('aria-label')).toBe('Afficher le nouveau mot de passe');

    bouton.click();
    await fixture.whenStable();
    expect(champ.type).toBe('text');
    expect(champ.value).toBe('saisie');
    expect(bouton.getAttribute('aria-label')).toBe('Masquer le nouveau mot de passe');

    bouton.click();
    await fixture.whenStable();
    expect(champ.type).toBe('password');
  });
});
