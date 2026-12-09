import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { IonInput, provideIonicAngular } from '@ionic/angular';
import { provideI18nTesting } from '../i18n/testing';
import { PasswordToggleComponent } from './password-toggle.component';

@Component({
  selector: 'er-test-password',
  imports: [IonInput, PasswordToggleComponent],
  template: `
    <ion-input label="Contrasenya" type="password">
      <er-password-toggle slot="end" />
    </ion-input>
  `,
})
class TestPasswordComponent {}

describe('PasswordToggleComponent', () => {
  it('shows and hides the password with a translated toggle button', async () => {
    await TestBed.configureTestingModule({
      imports: [TestPasswordComponent],
      providers: [provideIonicAngular(), provideI18nTesting()],
    }).compileComponents();
    const fixture = TestBed.createComponent(TestPasswordComponent);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const input = element.querySelector('ion-input') as HTMLIonInputElement;
    const button = element.querySelector('er-password-toggle ion-button') as HTMLElement;

    expect(button.getAttribute('aria-label')).toBe('Mostrar la contrasenya');
    expect(button.getAttribute('aria-pressed')).toBe('false');

    button.click();
    await fixture.whenStable();
    expect(input.type).toBe('text');
    expect(button.getAttribute('aria-label')).toBe('Amagar la contrasenya');
    expect(button.getAttribute('aria-pressed')).toBe('true');

    button.click();
    await fixture.whenStable();
    expect(input.type).toBe('password');
    expect(button.getAttribute('aria-label')).toBe('Mostrar la contrasenya');
  });
});
