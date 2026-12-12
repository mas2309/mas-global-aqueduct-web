import { Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { of } from 'rxjs';
import { access, authResponse } from '../../../testing/fixtures';
import { click, PageTestContext, settle, setUpPage, textOf, type } from '../../../testing/setup';
import { OrganizationRole } from '../../core/auth/auth.models';
import { isoDate } from '../reports/report.models';
import { ApprovalDialog } from './approval-dialog/approval-dialog';
import { BudgetPage } from './budget-page/budget-page';
import {
  Budget,
  BudgetAmounts,
  BudgetExecution,
  BudgetGroup,
  BudgetRow,
  BUDGETS_URL,
  Entry,
  Modification,
} from './budget.models';
import { EntryDialog } from './entry-dialog/entry-dialog';
import { ItemDialog } from './item-dialog/item-dialog';
import { ModificationDialog } from './modification-dialog/modification-dialog';
import { VoidDialog } from './void-dialog/void-dialog';
import { YearDialog } from './year-dialog/year-dialog';

const YEAR = new Date().getFullYear();
const URL_2 = `${BUDGETS_URL}/b1`;

function budget(overrides: Partial<Budget> = {}): Budget {
  return {
    id: 'b1',
    year: YEAR,
    status: 'APPROVED',
    approvalAct: 'Acuerdo 006',
    approvedOn: `${YEAR - 1}-12-01`,
    ...overrides,
  };
}

function amounts(overrides: Partial<BudgetAmounts> = {}): BudgetAmounts {
  return {
    initial: 1000,
    additions: 0,
    reductions: 0,
    credits: 0,
    counterCredits: 0,
    definitive: 1000,
    certified: 0,
    committed: 0,
    obligated: 0,
    paid: 0,
    available: 1000,
    collected: 0,
    ...overrides,
  };
}

function row(id: string, group: BudgetGroup, name: string, extra: Partial<BudgetAmounts> = {}) {
  const item = {
    id,
    group,
    code: `c-${id}`,
    name,
    fundingSource: null,
    initialAmount: 1000,
    invoiceService: null,
  };
  return { item, amounts: amounts(extra) } satisfies BudgetRow;
}

const WATER: BudgetRow = {
  ...row('water', 'CURRENT_INCOME', 'Venta de agua', { collected: 450 }),
  item: { ...row('water', 'CURRENT_INCOME', 'Venta de agua').item, invoiceService: 'WATER' },
};
const SUBSIDIES = row('subsidies', 'CURRENT_INCOME', 'Subsidios');
const PAYROLL = row('payroll', 'OPERATING', 'Nómina', { certified: 400, available: 600 });
const OFFICE = row('office', 'OPERATING', 'Papelería', { certified: 1000, available: 0 });
const CHEMICALS = row('chemicals', 'COMMERCIAL_OPERATION', 'Químicos');
const ROWS = [WATER, SUBSIDIES, PAYROLL, OFFICE, CHEMICALS];

function execution(overrides: Partial<BudgetExecution> = {}): BudgetExecution {
  return {
    budget: budget(),
    until: `${YEAR}-12-31`,
    rows: ROWS,
    incomeTotals: amounts({ definitive: 4000, collected: 450 }),
    expenseTotals: amounts({ definitive: 3000, committed: 300 }),
    finalBalance: 1000,
    unlinkedServices: [],
    ...overrides,
  };
}

function entry(overrides: Partial<Entry> = {}): Entry {
  return {
    id: 'e1',
    stage: 'CERTIFICATE',
    number: 7,
    parentId: null,
    itemId: 'payroll',
    itemCode: '2.1',
    itemName: 'Nómina',
    date: `${YEAR}-01-01`,
    amount: 400,
    released: 0,
    balance: 400,
    description: 'Nómina de enero',
    thirdPartyName: null,
    thirdPartyDocument: null,
    voidReason: null,
    ...overrides,
  };
}

let context: PageTestContext;

afterEach(() => {
  context.http.verify();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('BudgetPage', () => {
  let fixture: ComponentFixture<BudgetPage>;
  let element: HTMLElement;
  let dialogResult: unknown;
  const open = vi.fn();

  async function start(role: OrganizationRole, budgets: Budget[]): Promise<void> {
    open.mockReset().mockImplementation(() => ({ afterClosed: () => of(dialogResult) }));
    context = setUpPage({
      session: authResponse({ organization: access({ role }) }),
      providers: [{ provide: MatDialog, useValue: { open } }],
    });
    fixture = TestBed.createComponent(BudgetPage);
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(BUDGETS_URL).flush(budgets);
    await settle();
  }

  async function flushExecution(data: BudgetExecution = execution()): Promise<void> {
    context.http.expectOne((request) => request.url === `${URL_2}/execution`).flush(data);
    await settle();
  }

  async function show(label: string): Promise<void> {
    const button = [...element.querySelectorAll<HTMLElement>('mat-button-toggle button')].find(
      (candidate) => textOf(candidate) === label,
    );
    button?.click();
    await settle();
  }

  function clickText(label: string): void {
    const button = [...element.querySelectorAll<HTMLElement>('button')].find((candidate) =>
      textOf(candidate).includes(label),
    );
    if (!button) {
      throw new Error(`No button with ${label}`);
    }
    button.click();
  }

  /** Después de guardar se refrescan la lista de presupuestos y la ejecución. */
  async function flushReload(budgets: Budget[], data: BudgetExecution): Promise<void> {
    await settle();
    context.http.expectOne(BUDGETS_URL).flush(budgets);
    await flushExecution(data);
  }

  it('sin presupuestos invita a crear el primero', async () => {
    await start('ORG_ADMIN', []);
    expect(textOf(element)).toContain('Aún no hay presupuestos');

    dialogResult = budget({ status: 'DRAFT' });
    clickText('Nuevo presupuesto');
    await settle();
    context.http.expectOne(BUDGETS_URL).flush([budget({ status: 'DRAFT' })]);
    await settle();
    await flushExecution(execution({ budget: budget({ status: 'DRAFT' }) }));
    expect(textOf(element)).toContain('Borrador');
  });

  it('muestra la ejecución y ofrece cada acción solo donde corresponde', async () => {
    await start('ORG_ADMIN', [budget({ id: 'old', year: YEAR - 1 }), budget()]);
    await flushExecution();
    const text = textOf(element);

    expect(text).toContain('Acuerdo 006');
    expect(text).toContain('Recaudado: 11.3%');
    expect(text).toContain('Comprometido: 10%');
    expect(text).toContain('Se recauda con las facturas de Acueducto');
    expect(text).toContain('Gastos de operación comercial');
    // El recaudo de facturas es automático y el rubro sin saldo no admite certificados
    expect(element.querySelectorAll('[aria-label^="Registrar recaudo"]')).toHaveLength(1);
    expect(element.querySelectorAll('[aria-label^="Expedir certificado"]')).toHaveLength(2);

    dialogResult = entry();
    click(element, '[aria-label="Expedir certificado de Nómina"]');
    expect(open.mock.calls.at(-1)?.[1].data).toMatchObject({
      stage: 'CERTIFICATE',
      sourceId: 'payroll',
      balance: 600,
    });
    await flushReload([budget()], execution());
    click(element, '[aria-label="Registrar recaudo de Subsidios"]');
    expect(open.mock.calls.at(-1)?.[1].data).toMatchObject({
      stage: 'COLLECTION',
      balance: null,
      hint: expect.stringContaining('«Ingresos y gastos»'),
    });
    await flushReload([budget()], execution());
  });

  it('avisa de un servicio con recaudo que ningún rubro recoge', async () => {
    await start('ORG_ADMIN', [budget()]);
    await flushExecution(
      execution({ unlinkedServices: [{ serviceType: 'SANITATION', collected: 90000 }] }),
    );
    expect(textOf(element)).toContain('Las facturas pagadas de Aseo suman $90,000');
    expect(textOf(element)).toContain('Agrega un rubro de ingresos corrientes');
  });

  it('el operador solo consulta', async () => {
    await start('OPERATOR', [budget()]);
    await flushExecution();
    expect(textOf(element)).not.toContain('Nuevo presupuesto');
    expect(textOf(element)).not.toContain('Agregar rubro');
    expect(element.querySelectorAll('[aria-label^="Expedir certificado"]')).toHaveLength(0);
  });

  it('con un corte muestra las cifras de esa fecha y no deja registrar', async () => {
    await start('ORG_ADMIN', [budget()]);
    await flushExecution();
    (fixture.componentInstance as unknown as { until: { set(v: string): void } }).until.set(
      `${YEAR}-03-31`,
    );
    await settle();
    const request = context.http.expectOne((candidate) => candidate.url === `${URL_2}/execution`);
    expect(request.request.params.get('until')).toBe(`${YEAR}-03-31`);
    request.flush(execution({ until: `${YEAR}-03-31` }));
    await settle();
    expect(textOf(element)).toContain('Quita el corte para registrar');
    expect(element.querySelectorAll('[aria-label^="Expedir certificado"]')).toHaveLength(0);
  });

  it('arma, aprueba y elimina el borrador', async () => {
    const draft = budget({ status: 'DRAFT', approvalAct: null, approvedOn: null });
    const data = execution({ budget: draft });
    await start('ORG_ADMIN', [draft]);
    await flushExecution(data);

    dialogResult = PAYROLL.item;
    click(element, '[aria-label="Corregir Nómina"]');
    expect(open.mock.calls.at(-1)?.[1].data.item.id).toBe('payroll');
    await flushReload([draft], data);

    dialogResult = true;
    click(element, '[aria-label="Eliminar Nómina"]');
    context.http.expectOne({ method: 'DELETE', url: `${URL_2}/items/payroll` }).flush(null);
    await flushReload([draft], data);

    clickText('Eliminar borrador');
    context.http
      .expectOne({ method: 'DELETE', url: URL_2 })
      .flush(null, { status: 409, statusText: 'Conflict' });

    dialogResult = budget();
    clickText('Aprobar');
    await flushReload([budget()], execution());
    expect(textOf(element)).toContain('Aprobado');
  });

  it('modifica, exporta y cierra un año terminado', async () => {
    const past = budget({ year: YEAR - 1 });
    const data = execution({ budget: past });
    await start('ORG_ADMIN', [past]);
    await flushExecution(data);

    dialogResult = { number: 1 };
    clickText('Modificar');
    await flushReload([past], data);

    const names: string[] = [];
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:file', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    clickText('Para Excel');
    context.http
      .expectOne((request) => request.url === `${URL_2}/execution/export`)
      .flush(new Blob(['csv']));
    expect(names).toEqual([`ejecucion-presupuestal-${YEAR}-12-31.csv`]);

    dialogResult = true;
    clickText('Cerrar año');
    const closed = budget({ year: YEAR - 1, status: 'CLOSED' });
    context.http.expectOne(`${URL_2}/close`).flush(closed);
    await flushReload([closed], execution({ budget: closed }));
    expect(textOf(element)).toContain('Cerrado');
    expect(textOf(element)).not.toContain('Agregar rubro');
  });

  it('desde cada documento registra el siguiente, libera el saldo o anula', async () => {
    await start('ORG_ADMIN', [budget()]);
    await flushExecution();
    await show('Certificados (CDP)');
    const entries = () =>
      context.http
        .expectOne((request) => request.url === `${URL_2}/entries`)
        .flush([
          entry(),
          entry({ id: 'e2', number: 6, balance: 0, voidReason: 'Error de digitación' }),
        ]);
    entries();
    await settle();
    expect(textOf(element)).toContain('Anulado: Error de digitación');
    expect(element.querySelectorAll('[aria-label^="Anular el"]')).toHaveLength(1);

    dialogResult = entry({ stage: 'COMMITMENT', number: 1 });
    click(element, '[aria-label="Registrar compromiso (RP) del N.º 7"]');
    expect(open.mock.calls.at(-1)?.[1].data).toMatchObject({
      stage: 'COMMITMENT',
      sourceId: 'e1',
      balance: 400,
      minDate: `${YEAR}-01-01`,
    });
    await settle();
    entries();
    await flushExecution();

    dialogResult = true;
    click(element, '[aria-label="Liberar saldo del N.º 7"]');
    context.http.expectOne(`${URL_2}/entries/e1/release`).flush(entry({ balance: 0 }));
    await settle();
    entries();
    await flushExecution();

    dialogResult = entry({ voidReason: 'x' });
    click(element, '[aria-label="Anular el N.º 7"]');
    await settle();
    entries();
    await flushExecution();
  });

  it('lista las modificaciones con el nombre de los rubros', async () => {
    await start('VIEWER', [budget()]);
    await flushExecution();
    await show('Modificaciones');
    const modification: Modification = {
      id: 'm1',
      number: 1,
      type: 'TRANSFER',
      date: `${YEAR}-01-01`,
      act: 'Acuerdo 7',
      reason: 'Faltan químicos',
      lines: [
        { itemId: 'payroll', amount: -100 },
        { itemId: 'chemicals', amount: 100 },
      ],
      changesGroupTotals: true,
    };
    context.http.expectOne(`${URL_2}/modifications`).flush([modification]);
    await settle();
    expect(textOf(element)).toContain('c-payroll Nómina: -$100');
    expect(textOf(element)).toContain('Cambia el total de un grupo');
  });

  it('avisa si no puede cargar', async () => {
    await start('ORG_ADMIN', [budget()]);
    context.http
      .expectOne((request) => request.url === `${URL_2}/execution`)
      .flush(null, { status: 500, statusText: 'Error' });
    await settle();
    expect(textOf(element)).toContain('No pudimos cargar el presupuesto');
  });
});

describe('Diálogos del presupuesto', () => {
  const close = vi.fn();
  let element: HTMLElement;
  let form: FormGroup;
  let component: unknown;

  async function start<T>(dialog: Type<T>, data: unknown = null): Promise<void> {
    close.mockReset();
    context = setUpPage({
      providers: [
        { provide: MAT_DIALOG_DATA, useValue: data },
        { provide: MatDialogRef, useValue: { close } },
      ],
    });
    const fixture = TestBed.createComponent(dialog);
    element = fixture.nativeElement;
    component = fixture.componentInstance;
    form = (fixture.componentInstance as { form: FormGroup }).form;
    await settle();
  }

  async function submit(): Promise<void> {
    element.querySelector('form')?.dispatchEvent(new Event('submit'));
    await settle();
  }

  it('crea el año y explica si ya existe', async () => {
    await start(YearDialog);
    form.patchValue({ year: 1990 });
    await submit();
    form.patchValue({ year: 2027 });
    await submit();
    const request = context.http.expectOne(BUDGETS_URL);
    expect(request.request.body).toEqual({ year: 2027 });
    request.flush(null, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(textOf(element)).toContain('Ya hay un presupuesto para ese año');
    await submit();
    context.http.expectOne(BUDGETS_URL).flush(budget({ year: 2027 }));
    expect(close).toHaveBeenCalledWith(budget({ year: 2027 }));
  });

  it('aprueba con el acto y explica el déficit', async () => {
    await start(ApprovalDialog, budget({ status: 'DRAFT' }));
    await submit();
    type(element, 'input[formControlName="act"]', ' Acuerdo 006 ');
    await submit();
    const request = context.http.expectOne(`${URL_2}/approve`);
    expect(request.request.body).toEqual({ act: 'Acuerdo 006', approvedOn: isoDate(new Date()) });
    request.flush(null, { status: 422, statusText: 'Unprocessable' });
    await settle();
    expect(textOf(element)).toContain('los gastos no pueden superar los ingresos');
    await submit();
    context.http.expectOne(`${URL_2}/approve`).flush(budget());
    expect(close).toHaveBeenCalledWith(budget());
  });

  it('agrega un rubro de ingreso que se recauda con las facturas', async () => {
    await start(ItemDialog, { budget: budget({ status: 'DRAFT' }), item: null });
    await submit();
    form.patchValue({ group: 'CURRENT_INCOME', invoiceService: 'WATER' });
    type(element, 'input[formControlName="code"]', '1.1.02');
    type(element, 'input[formControlName="name"]', 'Venta de agua');
    type(element, 'input[formControlName="initialAmount"]', '30.000');
    await submit();
    const expected = {
      group: 'CURRENT_INCOME',
      code: '1.1.02',
      name: 'Venta de agua',
      fundingSource: null,
      initialAmount: 30000,
      invoiceService: 'WATER',
    };
    const request = context.http.expectOne(`${URL_2}/items`);
    expect(request.request.body).toEqual(expected);
    request.flush(null, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(textOf(element)).toContain('Ya hay un rubro con ese código');
    // Al pasarlo a gasto deja de recaudarse con las facturas
    form.patchValue({ group: 'INVESTMENT' });
    await submit();
    const retry = context.http.expectOne(`${URL_2}/items`);
    expect(retry.request.body.invoiceService).toBeNull();
    retry.flush(WATER.item);
    expect(close).toHaveBeenCalledWith(WATER.item);
  });

  it('corrige un rubro del borrador; en uno aprobado el rubro nuevo entra en cero', async () => {
    await start(ItemDialog, { budget: budget({ status: 'DRAFT' }), item: PAYROLL.item });
    await submit();
    context.http.expectOne({ method: 'PUT', url: `${URL_2}/items/payroll` }).flush(PAYROLL.item);

    TestBed.resetTestingModule();
    await start(ItemDialog, { budget: budget(), item: null });
    expect(textOf(element)).toContain('entra en cero');
    form.patchValue({ code: '2.3', name: 'Pozo' });
    await submit();
    const request = context.http.expectOne(`${URL_2}/items`);
    expect(request.request.body.initialAmount).toBe(0);
    request.flush(PAYROLL.item);
  });

  it('no deja pasar del saldo y pide el beneficiario en el registro', async () => {
    await start(EntryDialog, {
      budget: budget(),
      stage: 'COMMITMENT',
      sourceId: 'e1',
      source: 'Certificado N.º 7',
      balance: 400,
      description: 'Nómina',
      hint: 'Aclaración',
    });
    expect(textOf(element)).toContain('Saldo: $400');
    expect(textOf(element)).toContain('Aclaración');
    type(element, 'input[formControlName="thirdPartyName"]', 'Contratista');
    type(element, 'input[formControlName="amount"]', '401');
    await submit();
    type(element, 'input[formControlName="amount"]', '400');
    type(element, 'input[formControlName="thirdPartyName"]', '');
    await submit();
    type(element, 'input[formControlName="thirdPartyName"]', 'Contratista');
    await submit();
    const request = context.http.expectOne(`${URL_2}/entries`);
    expect(request.request.body).toEqual({
      stage: 'COMMITMENT',
      sourceId: 'e1',
      date: isoDate(new Date()),
      amount: 400,
      description: 'Nómina',
      thirdPartyName: 'Contratista',
      thirdPartyDocument: null,
    });
    request.flush(null, { status: 422, statusText: 'Unprocessable' });
    await settle();
    expect(textOf(element)).toContain('supera el saldo disponible');
    await submit();
    context.http.expectOne(`${URL_2}/entries`).flush(entry());
    expect(close).toHaveBeenCalledWith(entry());
  });

  it('traslada con valores positivos y avisa si cambia el total de un grupo', async () => {
    await start(ModificationDialog, { budget: budget(), rows: ROWS });
    form.patchValue({
      act: 'Acuerdo 7',
      reason: 'Faltan químicos',
      first: [{ itemId: 'payroll', amount: 100 }],
      second: [{ itemId: 'office', amount: 50 }],
    });
    await submit();
    expect(textOf(element)).toContain('Los dos lados deben sumar lo mismo');

    form.patchValue({ second: [{ itemId: 'office', amount: 100 }] });
    await settle();
    expect(textOf(element)).not.toContain('Cambia el total de un grupo');
    form.patchValue({ second: [{ itemId: 'payroll' }] });
    await submit();
    expect(textOf(element)).toContain('Cada rubro puede aparecer una sola vez');
    form.patchValue({ second: [{ itemId: 'chemicals' }] });
    await submit();
    expect(textOf(element)).toContain('Cambia el total de un grupo');

    const request = context.http.expectOne(`${URL_2}/modifications`);
    expect(request.request.body.lines).toEqual([
      { itemId: 'payroll', amount: -100 },
      { itemId: 'chemicals', amount: 100 },
    ]);
    request.flush(null, { status: 422, statusText: 'Unprocessable' });
    await settle();
    expect(textOf(element)).toContain('más de lo que tiene disponible');
  });

  it('una reducción resta en ingresos y gastos', async () => {
    await start(ModificationDialog, { budget: budget(), rows: ROWS });
    const actions = component as {
      add(side: string): void;
      remove(side: string, index: number): void;
      resetLines(): void;
    };
    form.patchValue({ type: 'REDUCTION', act: 'Acuerdo 8', reason: 'Menor recaudo' });
    actions.resetLines();
    actions.add('second');
    actions.remove('second', 1);
    form.patchValue({
      first: [{ itemId: 'subsidies', amount: 80 }],
      second: [{ itemId: 'payroll', amount: 80 }],
    });
    await submit();
    const request = context.http.expectOne(`${URL_2}/modifications`);
    expect(request.request.body).toMatchObject({
      type: 'REDUCTION',
      lines: [
        { itemId: 'subsidies', amount: -80 },
        { itemId: 'payroll', amount: -80 },
      ],
    });
    request.flush({ number: 2 });
    expect(close).toHaveBeenCalledWith({ number: 2 });
  });

  it('anula con motivo', async () => {
    await start(VoidDialog, { budgetId: 'b1', entryId: 'e1', title: 'Anular pago N.º 1' });
    await submit();
    type(element, 'input[formControlName="reason"]', 'Cheque devuelto');
    await submit();
    const request = context.http.expectOne(`${URL_2}/entries/e1/void`);
    expect(request.request.body).toEqual({ reason: 'Cheque devuelto' });
    request.flush(null, { status: 422, statusText: 'Unprocessable' });
    await settle();
    expect(textOf(element)).toContain('primero anula los documentos que salen de este');
    await submit();
    context.http.expectOne(`${URL_2}/entries/e1/void`).flush(entry({ voidReason: 'x' }));
    expect(close).toHaveBeenCalled();
  });
});
