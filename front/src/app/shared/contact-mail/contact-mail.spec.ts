import { TestBed } from '@angular/core/testing';
import { MAIL_ASSOCIATION } from '../../core/contact';
import { ContactMail } from './contact-mail';

async function afficher(entrees: { festival?: string; reservable?: boolean } = {}) {
  const fixture = TestBed.createComponent(ContactMail);
  for (const [nom, valeur] of Object.entries(entrees)) fixture.componentRef.setInput(nom, valeur);
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  const lien = (nom: string) =>
    element.querySelector(`[data-test="${nom}"]`)?.getAttribute('href') ?? null;
  return { fixture, element, lien };
}

describe('ContactMail', () => {
  it('prépare le mail de réservation avec le nom du festival, même accentué', async () => {
    const { lien } = await afficher({ festival: 'Fête & jeux d’été' });
    const url = new URL(lien('mail-reservation')!);
    expect(url.protocol).toBe('mailto:');
    expect(url.pathname).toBe(MAIL_ASSOCIATION);
    expect(url.searchParams.get('subject')).toBe('Réservation de tables : Fête & jeux d’été');
    expect(url.searchParams.get('body')).toContain('Festival : Fête & jeux d’été\r\n');
  });

  it('ne propose que la question quand il n’y a plus rien à réserver', async () => {
    const { lien } = await afficher({ festival: 'Festival 1', reservable: false });
    expect(lien('mail-reservation')).toBeNull();
    expect(new URL(lien('mail-question')!).searchParams.get('subject')).toBe(
      'Question : Festival 1',
    );
  });

  it('copie l’adresse, ou invite à la sélectionner si le navigateur refuse', async () => {
    const { fixture, element } = await afficher();
    const writeText = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(new Error());
    vi.stubGlobal('navigator', { clipboard: { writeText } });
    try {
      const statut = () => element.querySelector('[role="status"]')?.textContent;
      element.querySelector('button')!.click();
      await fixture.whenStable();
      await vi.waitFor(() => expect(statut()).toContain('Adresse copiée'));
      expect(writeText).toHaveBeenCalledWith(MAIL_ASSOCIATION);
      element.querySelector('button')!.click();
      await fixture.whenStable();
      await vi.waitFor(() => expect(statut()).toContain('Copie impossible'));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
