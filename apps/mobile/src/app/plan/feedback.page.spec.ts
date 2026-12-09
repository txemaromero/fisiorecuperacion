import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideIonicAngular, ToastController } from '@ionic/angular';
import { ChatStore } from '../chat/chat.store';
import { provideI18nTesting } from '../i18n/testing';
import {
  OfflineAttachments,
  type PendingUpload,
  type SaveOutcome,
} from '../offline/offline-attachments';
import { FeedbackPage } from './feedback.page';
import { PlanApi } from './plan.api';

const UPLOAD: PendingUpload = {
  localId: 'local-1',
  kind: 'IMAGE',
  mimeType: 'image/png',
  name: 'genoll.png',
  sizeBytes: 3,
};

describe('FeedbackPage · offline attachments (ADR-087)', () => {
  async function render(saved: SaveOutcome = { ok: true, upload: UPLOAD }) {
    const files = { save: vi.fn(async () => saved), remove: vi.fn(async () => undefined) };
    const api = {
      session: () => ({ value: signal(undefined) }),
      feedback: vi.fn(async () => ({ status: 'queued' as const })),
    };
    const toasts: string[] = [];
    await TestBed.configureTestingModule({
      imports: [FeedbackPage],
      providers: [
        provideRouter([]),
        provideIonicAngular(),
        provideI18nTesting(),
        { provide: PlanApi, useValue: api },
        { provide: OfflineAttachments, useValue: files },
        { provide: ChatStore, useValue: { draft: signal(null) } },
        {
          provide: ToastController,
          useValue: {
            create: async ({ message }: { message: string }) => {
              toasts.push(message);
              return { present: async () => undefined };
            },
          },
        },
      ],
    }).compileComponents();
    vi.spyOn(TestBed.inject(Router), 'navigateByUrl').mockResolvedValue(true);
    URL.createObjectURL = () => 'blob:preview';
    URL.revokeObjectURL = () => undefined;
    const fixture = TestBed.createComponent(FeedbackPage);
    fixture.componentRef.setInput('id', 's1');
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const pick = async (file: File) => {
      const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
      Object.defineProperty(input, 'files', { configurable: true, value: [file] });
      input.dispatchEvent(new Event('change'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      await fixture.whenStable();
    };
    return { fixture, element, files, api, toasts, pick, page: fixture.componentInstance };
  }

  const original = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  afterEach(() => {
    URL.createObjectURL = original.create;
    URL.revokeObjectURL = original.revoke;
  });

  it('keeps the photo on the device and sends it after the rating', async () => {
    const { element, files, api, pick, page } = await render();
    const photo = new File(['png'], 'genoll.png', { type: 'image/png' });
    await pick(photo);
    expect(files.save).toHaveBeenCalledWith(photo);
    expect(element.textContent).toContain('genoll.png');
    expect(element.textContent).toContain("S'enviaran després de la valoració, en segon pla");

    page.rating.set(3);
    await page.send();
    expect(api.feedback).toHaveBeenCalledWith(
      's1',
      expect.objectContaining({ rating: 3, hasDoubt: false }),
      [UPLOAD],
    );
    // Ja són de la cua: la pàgina no els esborra en sortir.
    TestBed.resetTestingModule();
    expect(files.remove).not.toHaveBeenCalled();
  });

  it('says why a file cannot be added and removes the ones left unsent', async () => {
    const tooBig = await render({ ok: false, reason: 'size', maxBytes: 10 * 1024 * 1024 });
    await tooBig.pick(new File(['x'], 'video.mp4', { type: 'video/mp4' }));
    expect(tooBig.toasts).toEqual(['El fitxer és massa gran: com a màxim, 10,5 MB.']);
    TestBed.resetTestingModule();

    const { files, pick } = await render();
    await pick(new File(['png'], 'genoll.png', { type: 'image/png' }));
    // Se surt sense enviar la valoració: el fitxer no s'ha de quedar al dispositiu.
    TestBed.resetTestingModule();
    expect(files.remove).toHaveBeenCalledWith('local-1');
  });
});
