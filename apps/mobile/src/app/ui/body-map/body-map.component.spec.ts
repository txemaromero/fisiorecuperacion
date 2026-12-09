import { TestBed } from '@angular/core/testing';
import { BODY_REGION_IDS, type CatalogZone } from '@e-rehab/shared';
import { provideIonicAngular } from '@ionic/angular';
import { I18n } from '../../i18n/i18n.service';
import { provideI18nTesting } from '../../i18n/testing';
import { BodyMapComponent } from './body-map.component';
import { BACK_REGIONS, FRONT_REGIONS } from './body-map.regions';

const zone = (slug: string, name: string, regions: string[]): CatalogZone => ({
  id: slug,
  slug,
  name,
  view: 'BOTH',
  svgRegionIds: regions,
  cocreationGroup: 'EEII',
  order: 0,
  treatmentCount: 1,
});

const ZONES = [
  zone('genoll', 'Genoll', ['knee-l', 'knee-r']),
  zone('espatlla', 'Espatlla', ['shoulder-l', 'shoulder-r']),
  zone('cervicals', 'Cervicals', ['neck']),
];

describe('BodyMapComponent', () => {
  async function render(selected: string | null = null) {
    await TestBed.configureTestingModule({
      imports: [BodyMapComponent],
      providers: [provideIonicAngular(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(BodyMapComponent);
    fixture.componentRef.setInput('zones', ZONES);
    fixture.componentRef.setInput('selected', selected);
    await fixture.whenStable();
    const selectedZones: string[] = [];
    fixture.componentInstance.zoneSelected.subscribe((z) => selectedZones.push(z.slug));
    return { fixture, element: fixture.nativeElement as HTMLElement, selectedZones };
  }

  it('only draws the regions of the zones it receives, one accessible button per zone', async () => {
    const { element } = await render();
    const regions = Array.from(element.querySelectorAll('.region'));
    // Vista de davant: genolls i espatlles (el coll és a la vista de darrere).
    expect(regions.map((r) => r.getAttribute('data-region')).sort()).toEqual([
      'knee-l',
      'knee-r',
      'shoulder-l',
      'shoulder-r',
    ]);
    const buttons = element.querySelectorAll('[role="button"]');
    expect(Array.from(buttons).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Espatlla',
      'Genoll',
    ]);
    expect(element.querySelectorAll('.region[tabindex="0"]')).toHaveLength(2);
    expect(element.querySelector('.hint')?.textContent?.trim()).toBe(
      'A la vista de darrere: Cervicals.',
    );
  });

  it('follows the app language', async () => {
    const { fixture, element } = await render();
    TestBed.inject(I18n).use('es', false);
    await fixture.whenStable();
    expect(element.querySelector('ion-segment')?.textContent).toContain('Detrás');
    expect(element.querySelector('svg')?.getAttribute('aria-label')).toBe(
      'Figura humana, vista de delante',
    );
    expect(element.querySelector('.hint')?.textContent?.trim()).toBe(
      'En la vista de detrás: Cervicals.',
    );
  });

  it('selects a zone with a click or the keyboard', async () => {
    const { element, selectedZones } = await render();
    const knee = element.querySelector<SVGElement>('[data-zone="genoll"][role="button"]')!;
    knee.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    knee.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    knee.dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    expect(selectedZones).toEqual(['genoll', 'genoll', 'genoll']);
  });

  it('highlights the selected zone on every region', async () => {
    const { element } = await render('genoll');
    const selected = element.querySelectorAll('.region.selected');
    expect(
      Array.from(selected)
        .map((r) => r.getAttribute('data-region'))
        .sort(),
    ).toEqual(['knee-l', 'knee-r']);
    expect(
      element.querySelector('[data-zone="genoll"][role="button"]')?.getAttribute('aria-pressed'),
    ).toBe('true');
  });
});

describe('body map regions', () => {
  it('draws exactly the regions the API accepts in the zones (BODY_REGION_IDS)', () => {
    const drawn = new Set([...FRONT_REGIONS, ...BACK_REGIONS].map((region) => region.id));
    expect([...drawn].sort()).toEqual([...BODY_REGION_IDS].sort());
  });
});
