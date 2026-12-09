import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideI18nTesting } from '../i18n/testing';
import {
  markReady,
  READY_MARK,
  SPLASH_LEAVE_MS,
  SPLASH_MS,
  SplashComponent,
} from './splash.component';

@Component({ selector: 'er-test-home', template: '<h1>Inici</h1>' })
class TestHomeComponent {}

const readyMarks = () => performance.getEntriesByName(READY_MARK, 'mark');

describe('SplashComponent', () => {
  beforeEach(() => performance.clearMarks(READY_MARK));

  it('marks the first real screen only once', () => {
    markReady();
    markReady();
    expect(readyMarks()).toHaveLength(1);
  });

  it('marks «er:ready» when the splash is gone and the first navigation has ended', async () => {
    await TestBed.configureTestingModule({
      imports: [SplashComponent],
      providers: [
        provideRouter([{ path: '', component: TestHomeComponent }]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    await TestBed.inject(Router).navigateByUrl('/');

    const fixture = TestBed.createComponent(SplashComponent);
    await fixture.whenStable();
    // Sense connexió: l'splash es mostra igualment, sense patrocinadors.
    TestBed.inject(HttpTestingController)
      .expectOne((request) => request.url.endsWith('/config'))
      .flush(null, { status: 0, statusText: 'offline' });
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('.splash')).not.toBeNull();
    expect(readyMarks()).toHaveLength(0);

    await new Promise((resolve) => setTimeout(resolve, SPLASH_MS + SPLASH_LEAVE_MS + 50));
    await fixture.whenStable();
    expect(element.querySelector('.splash')).toBeNull();
    expect(readyMarks()).toHaveLength(1);
  });
});
