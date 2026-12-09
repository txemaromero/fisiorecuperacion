import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { StudyStatus } from '@e-rehab/shared';
import { provideI18nTesting } from '../i18n/testing';
import { BoStudyApi } from './bo-study.api';
import { enrollmentCounts, filenameFromDisposition, saveBlob } from './study-helpers';
import { StudyPage } from './study.page';

describe('study export helpers', () => {
  it('takes the file name from Content-Disposition or falls back to the default one', () => {
    const fallback = 'fisiorecuperacion-estudi-2026-11-28.csv';
    expect(
      filenameFromDisposition(
        'attachment; filename="fisiorecuperacion-estudi-2026-11-27.csv"',
        fallback,
      ),
    ).toBe('fisiorecuperacion-estudi-2026-11-27.csv');
    expect(filenameFromDisposition('attachment; filename=estudi.json', fallback)).toBe(
      'estudi.json',
    );
    expect(
      filenameFromDisposition(
        `attachment; filename="estudi.csv"; filename*=UTF-8''estudi%20%C3%A0.csv`,
        fallback,
      ),
    ).toBe('estudi à.csv');
    // Mai cap camí: només el nom del fitxer.
    expect(filenameFromDisposition('attachment; filename="../../etc/passwd"', fallback)).toBe(
      'passwd',
    );
    expect(filenameFromDisposition('attachment', fallback)).toBe(fallback);
    expect(filenameFromDisposition('attachment; filename=""', fallback)).toBe(fallback);
    expect(filenameFromDisposition(null, fallback)).toBe(fallback);
  });

  it('counts the groups of an enrolment', () => {
    expect(enrollmentCounts({ a: 'INTERVENTION', b: 'CONTROL', c: 'INTERVENTION' })).toEqual({
      INTERVENTION: 2,
      CONTROL: 1,
    });
    expect(enrollmentCounts({})).toEqual({ INTERVENTION: 0, CONTROL: 0 });
  });

  it('downloads the file with a temporary link', () => {
    const create = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:estudi');
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const clicks: { href: string; download: string }[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      clicks.push({ href: this.href, download: this.download });
    });
    vi.useFakeTimers();
    try {
      saveBlob(new Blob(['a,b']), 'estudi.csv');
      expect(clicks).toEqual([{ href: 'blob:estudi', download: 'estudi.csv' }]);
      expect(document.querySelector('a[download]')).toBeNull();
      vi.runAllTimers();
      expect(revoke).toHaveBeenCalledWith('blob:estudi');
    } finally {
      vi.useRealTimers();
      create.mockRestore();
      revoke.mockRestore();
      click.mockRestore();
    }
  });
});

describe('BoStudyApi.export', () => {
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
  });

  it('asks for the format and uses the name proposed by the API', async () => {
    const api = TestBed.inject(BoStudyApi);
    const http = TestBed.inject(HttpTestingController);
    const pending = api.export('json');
    const req = http.expectOne('/api/bo/exports/study?format=json');
    expect(req.request.responseType).toBe('blob');
    req.flush(new Blob(['{}'], { type: 'application/json' }), {
      headers: {
        'Content-Disposition': 'attachment; filename="fisiorecuperacion-estudi-2026-11-27.json"',
      },
    });
    const file = await pending;
    expect(file.filename).toBe('fisiorecuperacion-estudi-2026-11-27.json');
    expect(await file.blob.text()).toBe('{}');
  });

  it('reads the error code from a blob error body', async () => {
    const api = TestBed.inject(BoStudyApi);
    const http = TestBed.inject(HttpTestingController);
    const pending = api.export('csv');
    http
      .expectOne('/api/bo/exports/study?format=csv')
      .flush(new Blob([JSON.stringify({ statusCode: 403, code: 'FORBIDDEN', message: 'No' })]), {
        status: 403,
        statusText: 'Forbidden',
      });
    await expect(pending).rejects.toMatchObject({ status: 403, error: { code: 'FORBIDDEN' } });
  });
});

describe('StudyPage', () => {
  const status = (overrides: Partial<StudyStatus> = {}): StudyStatus => ({
    settings: { enabled: true, seed: 'llavor-de-prova', followUpDays: 90 },
    groups: { INTERVENTION: 1, CONTROL: 0 },
    participants: [
      {
        patient: { id: 'p1', fullName: 'Anna Puig' },
        group: 'INTERVENTION',
        enrolledAt: '2026-11-25T10:00:00.000Z',
        usage: { sessionsCompleted: 4, activeDays: 3, messages: 2 },
        initialAssessment: 'DONE',
        finalAssessment: 'NOT_DUE',
        finalDueOn: '2027-02-23',
      },
    ],
    candidates: [
      { id: 'p2', fullName: 'Pau Soler' },
      { id: 'p3', fullName: 'Joan Mas' },
    ],
    ...overrides,
  });

  it('locks the seed with participants and enrols the selected candidates', async () => {
    await TestBed.configureTestingModule({
      imports: [StudyPage],
      providers: [
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        provideI18nTesting(),
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(StudyPage);
    const http = TestBed.inject(HttpTestingController);
    const element = fixture.nativeElement as HTMLElement;
    const settle = async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const button = (text: string) =>
      Array.from(element.querySelectorAll('button')).find((b) =>
        b.textContent?.trim().startsWith(text),
      );

    http.expectOne('/api/bo/study').flush(status());
    await settle();
    const form = fixture.componentInstance.form;
    expect(form.controls.seed.disabled).toBe(true);
    expect(element.textContent).toContain('No es pot canviar perquè ja hi ha participants');
    const table = element.querySelector('[data-testid="study-participants"]')!;
    expect(table.textContent).toContain('Anna Puig');
    expect(table.textContent).toContain('Intervenció');
    expect(table.textContent).toContain('Encara no toca');
    expect(table.textContent).toContain('23/02/2027');
    expect(element.querySelector('[data-testid="export-csv"]')?.textContent?.trim()).toBe(
      'Descarregar CSV',
    );
    expect(element.querySelector('[data-testid="export-json"]')?.textContent?.trim()).toBe(
      'Descarregar JSON',
    );

    expect(button('Inscriure i assignar el grup')!.disabled).toBe(true);
    element.querySelector<HTMLInputElement>('fieldset mat-checkbox input')!.click();
    await settle();
    expect(button('Inscriure i assignar el grup')!.textContent?.trim()).toBe(
      'Inscriure i assignar el grup (1)',
    );
    button('Inscriure i assignar el grup')!.click();
    const enroll = http.expectOne('/api/bo/study/participants');
    expect(enroll.request.body).toEqual({ patientIds: ['p2'] });
    enroll.flush({ p2: 'CONTROL' });
    await settle();
    http
      .expectOne('/api/bo/study')
      .flush(status({ candidates: [{ id: 'p3', fullName: 'Joan Mas' }] }));
    await settle();
    expect(element.textContent).not.toContain('Pau Soler');

    // La configuració s'envia amb la llavor encara que el camp estigui bloquejat.
    form.controls.followUpDays.setValue(120);
    const saving = fixture.componentInstance.saveSettings();
    const put = http.expectOne('/api/bo/study/settings');
    expect(put.request.body).toEqual({ enabled: true, seed: 'llavor-de-prova', followUpDays: 120 });
    put.flush({ enabled: true, seed: 'llavor-de-prova', followUpDays: 120 });
    await settle();
    http.expectOne('/api/bo/study').flush(status());
    await saving;
    http.verify();
  });
});
