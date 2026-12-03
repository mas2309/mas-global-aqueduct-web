import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { access, authResponse } from '../../../testing/fixtures';
import { PageTestContext, settle, setUpPage, textOf, type } from '../../../testing/setup';
import { MeetingDetail } from './meeting-detail/meeting-detail';
import { MeetingList } from './meeting-list/meeting-list';
import { Meeting, MeetingRecord, MEETINGS_URL, recordLabel, Registration } from './meeting.models';

const MEETING_ID = '99999999-9999-9999-9999-999999999999';
const URL = `${MEETINGS_URL}/${MEETING_ID}`;
const QR = 'https://portal.mas.test/p/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789_-AbCd';

function meeting(overrides: Partial<Meeting> = {}): Meeting {
  return {
    id: MEETING_ID,
    title: 'Asamblea general',
    heldOn: '2026-12-05',
    fineAmount: 20000,
    status: 'OPEN',
    openedAt: '2026-12-05T23:00:00Z',
    closedAt: null,
    createdAt: '2026-12-01T15:00:00Z',
    settledAt: null,
    cancelledAt: null,
    cancellationReason: null,
    attended: 0,
    pendingExcuses: 0,
    approvedExcuses: 0,
    rejectedExcuses: 0,
    fined: 0,
    ...overrides,
  };
}

function record(overrides: Partial<MeetingRecord> = {}): MeetingRecord {
  return {
    id: 'rec-1',
    subscriberId: 'sub-1',
    subscriberCode: 42,
    subscriberName: 'Ana Ruiz',
    kind: 'ATTENDED',
    method: 'QR',
    channel: 'WEB',
    notes: null,
    excuseStatus: null,
    reviewNotes: null,
    reviewedAt: null,
    registeredBy: null,
    registeredAt: '2026-12-05T23:10:00Z',
    ...overrides,
  };
}

const EXCUSE = record({
  id: 'rec-2',
  subscriberId: 'sub-2',
  subscriberCode: 43,
  subscriberName: 'Carla Paz',
  kind: 'EXCUSED',
  method: 'MANUAL',
  notes: 'Incapacidad médica',
  excuseStatus: 'PENDING',
});

describe('Reuniones', () => {
  let context: PageTestContext;

  afterEach(() => context.http.verify());

  it('nombra cada registro: asistió o el estado de su excusa', () => {
    context = setUpPage();
    expect(recordLabel(record())).toBe('Asistió');
    expect(recordLabel(EXCUSE)).toBe('Excusa pendiente');
    expect(recordLabel({ kind: 'EXCUSED', excuseStatus: 'APPROVED' })).toBe('Excusa aprobada');
  });

  describe('MeetingList', () => {
    it('lista las reuniones; solo el administrador las programa', async () => {
      context = setUpPage({
        session: authResponse({ organization: access({ role: 'ORG_ADMIN' }) }),
      });
      const fixture = TestBed.createComponent(MeetingList);
      await settle();
      context.http.expectOne(MEETINGS_URL).flush([meeting(), meeting({ id: 'm2', fineAmount: 0 })]);
      await settle();
      const text = textOf(fixture.nativeElement);

      expect(text).toContain('Asamblea general');
      expect(text).toContain('Llamado a lista abierto');
      expect(text).toContain('Sin multa');
      expect(text).toContain('Programar reunión');
    });

    it('el punto de recaudo no programa', async () => {
      context = setUpPage({
        session: authResponse({ organization: access({ role: 'COLLECTOR' }) }),
      });
      const fixture = TestBed.createComponent(MeetingList);
      await settle();
      context.http.expectOne(MEETINGS_URL).flush([]);
      await settle();

      expect(textOf(fixture.nativeElement)).toContain('No hay reuniones con este filtro');
      expect(textOf(fixture.nativeElement)).not.toContain('Programar reunión');
    });
  });

  describe('MeetingDetail', () => {
    async function open(
      item: Meeting,
      records: MeetingRecord[],
      role: 'ORG_ADMIN' | 'COLLECTOR' = 'ORG_ADMIN',
    ) {
      context = setUpPage({
        session: authResponse({ organization: access({ role }) }),
        providers: [
          {
            provide: MatDialog,
            useValue: { open: () => ({ afterClosed: () => of(true) }) },
          },
        ],
      });
      const fixture = TestBed.createComponent(MeetingDetail);
      fixture.componentRef.setInput('id', MEETING_ID);
      await settle();
      context.http.expectOne(URL).flush(item);
      context.http.expectOne(`${URL}/records`).flush(records);
      await settle();
      return fixture;
    }

    async function scan(fixture: { nativeElement: HTMLElement }, response: Registration | 404) {
      type(fixture.nativeElement, 'input[name="code"]', QR);
      await settle();
      fixture.nativeElement.querySelector('form.scan')!.dispatchEvent(new Event('submit'));
      const request = context.http.expectOne(`${URL}/attendance/scan`);
      expect(request.request.body).toEqual({ code: QR, channel: 'WEB' });
      if (response === 404) {
        request.flush({ status: 404 }, { status: 404, statusText: 'Not Found' });
      } else {
        request.flush(response);
      }
      await settle();
    }

    it('con la toma abierta registra el QR, lo confirma y deja el campo listo', async () => {
      const fixture = await open(meeting(), []);
      const input = fixture.nativeElement.querySelector('input[name="code"]') as HTMLInputElement;
      expect(document.activeElement).toBe(input);

      await scan(fixture, { alreadyRegistered: false, record: record() });
      context.http.expectOne(URL).flush(meeting({ attended: 1 }));
      context.http.expectOne(`${URL}/records`).flush([record()]);
      await settle();
      const text = textOf(fixture.nativeElement);

      expect(text).toContain('Asistencia registrada: 000042 · Ana Ruiz');
      expect(input.value).toBe('');
      expect(document.activeElement).toBe(input);
      expect(text).toContain('QR del recibo · Web');
    });

    it('avisa si ya estaba registrado o si el QR no es de este acueducto', async () => {
      const fixture = await open(meeting({ attended: 1 }), [record()]);

      await scan(fixture, { alreadyRegistered: true, record: record() });
      expect(textOf(fixture.nativeElement)).toContain('000042 · Ana Ruiz ya estaba registrado');

      await scan(fixture, 404);
      expect(textOf(fixture.nativeElement)).toContain(
        'Este QR no corresponde a ningún suscriptor de este acueducto',
      );
    });

    it('programada: el administrador habilita la toma y no hay campo de escaneo', async () => {
      const fixture = await open(meeting({ status: 'SCHEDULED', openedAt: null }), []);
      const text = textOf(fixture.nativeElement);

      expect(text).toContain('Habilitar llamado a lista');
      expect(text).toContain('Registrar excusa');
      expect(fixture.nativeElement.querySelector('input[name="code"]')).toBeNull();
    });

    it('cerrada con excusas pendientes: no deja liquidar hasta resolverlas', async () => {
      const fixture = await open(meeting({ status: 'CLOSED', attended: 1, pendingExcuses: 1 }), [
        record(),
        EXCUSE,
      ]);
      context.http
        .expectOne(`${URL}/absentees`)
        .flush([{ subscriberId: 'sub-2', subscriberCode: 43, subscriberName: 'Carla Paz' }]);
      await settle();
      const text = textOf(fixture.nativeElement);

      expect(text).toContain('Aprueba o rechaza las excusas pendientes para poder liquidar');
      expect(text).toContain('Excusa pendiente');
      expect(text).toContain('000043 · Carla Paz');
      const settleButton = [...fixture.nativeElement.querySelectorAll('button')].find(
        (button: HTMLButtonElement) => textOf(button).includes('Liquidar multas'),
      ) as HTMLButtonElement;
      expect(settleButton.disabled).toBe(true);

      const approve = [...fixture.nativeElement.querySelectorAll('button')].find(
        (button: HTMLButtonElement) => textOf(button) === 'Aprobar',
      ) as HTMLButtonElement;
      approve.click();
      const review = context.http.expectOne(`${URL}/excuses/rec-2/review`);
      expect(review.request.body).toEqual({ approved: true });
      review.flush({ ...EXCUSE, excuseStatus: 'APPROVED' });
      await settle();
      context.http
        .expectOne(URL)
        .flush(meeting({ status: 'CLOSED', attended: 1, approvedExcuses: 1 }));
      context.http
        .expectOne(`${URL}/records`)
        .flush([record(), { ...EXCUSE, excuseStatus: 'APPROVED' }]);
      context.http.expectOne(`${URL}/absentees`).flush([]);
      await settle();

      expect(settleButton.disabled).toBe(false);
      expect(textOf(fixture.nativeElement)).toContain('Todos los suscriptores activos asistieron');
    });

    it('liquidar pide confirmación y muestra las multas', async () => {
      const fixture = await open(meeting({ status: 'CLOSED', attended: 1 }), [record()]);
      context.http
        .expectOne(`${URL}/absentees`)
        .flush([{ subscriberId: 'sub-3', subscriberCode: 44, subscriberName: 'Eva Ríos' }]);
      await settle();

      const settleButton = [...fixture.nativeElement.querySelectorAll('button')].find(
        (button: HTMLButtonElement) => textOf(button).includes('Liquidar multas'),
      ) as HTMLButtonElement;
      settleButton.click();
      context.http
        .expectOne(`${URL}/settle`)
        .flush(meeting({ status: 'SETTLED', attended: 1, fined: 1 }));
      await settle();
      context.http.expectOne(`${URL}/records`).flush([record()]);
      context.http.expectOne(`${URL}/fines`).flush([
        {
          subscriberId: 'sub-3',
          subscriberCode: 44,
          subscriberName: 'Eva Ríos',
          amount: 20000,
          chargeId: 'charge-1',
        },
      ]);
      await settle();
      const text = textOf(fixture.nativeElement);

      expect(text).toContain('Liquidada');
      expect(text).toContain('Multas programadas');
      expect(text).toContain('000044 · Eva Ríos');
      expect(text).not.toContain('Cancelar reunión');
    });

    it('el punto de recaudo escanea pero no maneja la reunión ni resuelve excusas', async () => {
      const fixture = await open(meeting({ pendingExcuses: 1 }), [EXCUSE], 'COLLECTOR');
      const text = textOf(fixture.nativeElement);

      expect(fixture.nativeElement.querySelector('input[name="code"]')).not.toBeNull();
      expect(text).toContain('Registrar excusa');
      expect(text).not.toContain('Cerrar llamado a lista');
      expect(text).not.toContain('Cancelar reunión');
      expect(text).not.toContain('Aprobar');
    });
  });
});
