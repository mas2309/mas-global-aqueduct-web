import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { click, PageTestContext, settle, setUpPage, textOf, type } from '../../../../testing/setup';
import { SUBSCRIBER_ID } from '../../../../testing/subscriber-fixtures';
import { ScheduledCharge } from '../invoice.models';
import { SCHEDULED_CHARGES_URL } from '../invoices-api';
import { ScheduledChargeDialog } from '../scheduled-charge-dialog/scheduled-charge-dialog';
import { ScheduledCharges } from './scheduled-charges';

const LIST_URL = `${SCHEDULED_CHARGES_URL}?subscriberId=${SUBSCRIBER_ID}`;

function charge(overrides: Partial<ScheduledCharge> = {}): ScheduledCharge {
  return {
    id: 'multa',
    subscriberId: SUBSCRIBER_ID,
    description: 'Inasistencia a reunión',
    amount: 20000,
    status: 'PENDING',
    createdAt: '2026-11-20T15:00:00Z',
    ...overrides,
  };
}

describe('ScheduledCharges', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<ScheduledCharges>;
  let element: HTMLElement;
  let dialogResult: unknown;

  afterEach(() => context.http.verify());

  async function open(charges: ScheduledCharge[], editable = true): Promise<void> {
    dialogResult = true;
    context = setUpPage({
      providers: [
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(dialogResult) }) } },
      ],
    });
    fixture = TestBed.createComponent(ScheduledCharges);
    fixture.componentRef.setInput('subscriberId', SUBSCRIBER_ID);
    fixture.componentRef.setInput('editable', editable);
    element = fixture.nativeElement;
    await settle();
    await load(charges);
  }

  async function load(charges: ScheduledCharge[]): Promise<void> {
    context.http.expectOne(LIST_URL).flush(charges);
    await settle();
  }

  function button(label: string): HTMLButtonElement | undefined {
    return [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      textOf(candidate).includes(label),
    );
  }

  it('muestra los cobros y solo deja quitar los pendientes', async () => {
    await open([
      charge(),
      charge({ id: 'billed', description: 'Reconexión', amount: 35000, status: 'BILLED' }),
    ]);
    const text = textOf(element);

    expect(text).toContain('Inasistencia a reunión');
    expect(text).toContain('$20,000');
    expect(text).toContain('Pendiente');
    expect(text).toContain('Facturado');
    expect(element.querySelectorAll('.charge button')).toHaveLength(1);
  });

  it('agrega un cobro desde el diálogo', async () => {
    await open([]);
    expect(textOf(element)).toContain('Sin otros cobros programados');

    dialogResult = charge();
    button('Agregar otro cobro')?.click();
    await settle();
    await load([charge()]);

    expect(document.body.textContent).toContain('va en la próxima factura');
    expect(textOf(element)).toContain('Inasistencia a reunión');
  });

  it('quita un cobro pendiente y avisa si ya se facturó', async () => {
    await open([charge()]);
    const url = `${SCHEDULED_CHARGES_URL}/multa/remove`;

    dialogResult = false;
    button('Quitar')?.click();
    context.http.expectNone(url);

    dialogResult = true;
    button('Quitar')?.click();
    context.http
      .expectOne(url)
      .flush({ status: 422 }, { status: 422, statusText: 'Unprocessable' });
    await settle();
    expect(document.body.textContent).toContain('ya se facturó');

    button('Quitar')?.click();
    context.http.expectOne(url).flush(charge({ status: 'REMOVED' }));
    await settle();
    await load([charge({ status: 'REMOVED' })]);
    expect(document.body.textContent).toContain('Cobro quitado');
    expect(textOf(element)).toContain('Quitado');
  });

  it('quien solo consulta no agrega ni quita', async () => {
    await open([charge()], false);

    expect(button('Agregar otro cobro')).toBeUndefined();
    expect(button('Quitar')).toBeUndefined();
  });
});

describe('ScheduledChargeDialog', () => {
  const dialogRef = { close: vi.fn() };
  let context: PageTestContext;

  afterEach(() => context.http.verify());

  async function render(): Promise<HTMLElement> {
    dialogRef.close.mockReset();
    context = setUpPage({
      providers: [
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: SUBSCRIBER_ID },
      ],
    });
    const fixture = TestBed.createComponent(ScheduledChargeDialog);
    await settle();
    return fixture.nativeElement;
  }

  it('pide concepto y valor y registra el cobro', async () => {
    const element = await render();

    click(element, 'button[type=submit]');
    await settle();
    context.http.expectNone(SCHEDULED_CHARGES_URL);
    expect(textOf(element)).toContain('Indica el concepto');

    type(element, 'input[formcontrolname=description]', ' Inasistencia a reunión ');
    type(element, 'input[formcontrolname=amount]', '20000');
    click(element, 'button[type=submit]');
    const request = context.http.expectOne(SCHEDULED_CHARGES_URL);
    expect(request.request.body).toEqual({
      subscriberId: SUBSCRIBER_ID,
      description: 'Inasistencia a reunión',
      amount: 20000,
    });
    request.flush(charge());

    expect(dialogRef.close).toHaveBeenCalledWith(charge());
  });
});
