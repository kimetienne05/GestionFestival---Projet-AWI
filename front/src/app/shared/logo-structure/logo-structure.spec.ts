import { TestBed } from '@angular/core/testing';
import { LogoStructure, initiales } from './logo-structure';

async function creer(url: string | null) {
  const fixture = TestBed.createComponent(LogoStructure);
  fixture.componentRef.setInput('nom', 'Éditions Lune Bleue');
  fixture.componentRef.setInput('url', url);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement as HTMLElement };
}

describe('LogoStructure', () => {
  it('prend les initiales des deux premiers mots', () => {
    expect(initiales('Éditions Lune Bleue')).toBe('ÉL');
    expect(initiales('animajeux')).toBe('A');
    expect(initiales("L'Atelier")).toBe('LA');
  });

  it('affiche les initiales sans logo', async () => {
    const { element } = await creer(null);
    expect(element.querySelector('img')).toBeNull();
    expect(element.textContent?.trim()).toBe('ÉL');
  });

  it('affiche le logo, puis les initiales si l’image ne se charge pas', async () => {
    const { fixture, element } = await creer('https://exemple.test/a.png');
    const image = element.querySelector('img')!;
    expect(image.getAttribute('src')).toBe('https://exemple.test/a.png');
    image.dispatchEvent(new Event('error'));
    await fixture.whenStable();
    expect(element.querySelector('img')).toBeNull();
    expect(element.textContent?.trim()).toBe('ÉL');

    fixture.componentRef.setInput('url', 'https://exemple.test/b.png');
    await fixture.whenStable();
    expect(element.querySelector('img')).not.toBeNull();
  });
});
