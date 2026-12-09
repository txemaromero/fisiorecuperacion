import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideIonicAngular } from '@ionic/angular';
import { provideI18nTesting } from '../i18n/testing';
import { TABS } from './tabs.config';
import { TabsPage } from './tabs.page';

describe('TabsPage', () => {
  it('defines the five tabs in the wireframe order', () => {
    expect(TABS.map((tab) => tab.path)).toEqual([
      'exercicis',
      'xat',
      'tele-fisio',
      'calendari',
      'configuracio',
    ]);
  });

  it('renders one tab button per tab with its label', async () => {
    await TestBed.configureTestingModule({
      imports: [TabsPage],
      providers: [provideIonicAngular(), provideRouter([]), provideI18nTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(TabsPage);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const buttons = Array.from(element.querySelectorAll('ion-tab-button'));

    expect(buttons).toHaveLength(5);
    // Angular assigna `tab` com a propietat del web component, no com a atribut.
    expect(buttons.map((button) => (button as HTMLIonTabButtonElement).tab)).toEqual(
      TABS.map((tab) => tab.path),
    );
    expect(buttons.map((button) => button.textContent?.trim())).toEqual([
      'Exercicis',
      'Xat',
      'Tele Fisio',
      'Calendari',
      'Configuració',
    ]);
  });
});
