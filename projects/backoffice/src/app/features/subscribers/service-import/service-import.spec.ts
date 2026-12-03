import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PageTestContext, settle, setUpPage, textOf } from '../../../../testing/setup';
import { SERVICE_IMPORT_URL, ServiceImport } from './service-import';

describe('ServiceImport', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<ServiceImport>;
  let element: HTMLElement;
  const csv = new File(['medidor;servicio\nMED-001;aseo\n'], 'servicios.csv', {
    type: 'text/csv',
  });

  beforeEach(async () => {
    context = setUpPage();
    fixture = TestBed.createComponent(ServiceImport);
    element = fixture.nativeElement;
    await settle();
  });

  afterEach(() => {
    context.http.verify();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('usa la carga de servicios y descarga su plantilla', async () => {
    const input = element.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [csv], configurable: true });
    input.dispatchEvent(new Event('change'));
    context.http
      .expectOne(`${SERVICE_IMPORT_URL}/columns`)
      .flush({ columns: [], requiredGroups: [] });
    context.http
      .expectOne(`${SERVICE_IMPORT_URL}/analyze`)
      .flush({ status: 400 }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(document.body.textContent).toContain(
      '«servicio» y «medidor», «codigo_anterior», «predio» o «suscriptor»',
    );

    const names: string[] = [];
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:file', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    [...element.querySelectorAll<HTMLButtonElement>('button')]
      .find((button) => textOf(button).includes('Descargar plantilla'))
      ?.click();
    context.http.expectOne(`${SERVICE_IMPORT_URL}/template`).flush(new Blob(['csv']));
    await settle();
    expect(names).toEqual(['plantilla-servicios.csv']);
  });
});
