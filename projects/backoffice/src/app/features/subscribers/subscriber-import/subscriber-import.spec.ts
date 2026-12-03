import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PageTestContext, settle, setUpPage, textOf } from '../../../../testing/setup';
import { IMPORT_URL, SubscriberImport } from './subscriber-import';

describe('SubscriberImport', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<SubscriberImport>;
  let element: HTMLElement;
  const csv = new File(['nombre;direccion\nMaría;Calle 1\n'], 'suscriptores.csv', {
    type: 'text/csv',
  });

  beforeEach(async () => {
    context = setUpPage();
    fixture = TestBed.createComponent(SubscriberImport);
    element = fixture.nativeElement;
    await settle();
  });

  afterEach(() => {
    context.http.verify();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function button(label: string): HTMLButtonElement | undefined {
    return [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      textOf(candidate).includes(label),
    );
  }

  it('acepta CSV y Excel, revisa el archivo de la plantilla y lo importa', async () => {
    const input = element.querySelector<HTMLInputElement>(
      'input[aria-label="Archivo de suscriptores (CSV o Excel)"]',
    )!;
    expect(input.accept).toContain('.xlsx');
    Object.defineProperty(input, 'files', { value: [csv], configurable: true });
    input.dispatchEvent(new Event('change'));

    context.http.expectOne(`${IMPORT_URL}/columns`).flush({ columns: [], requiredGroups: [] });
    context.http.expectOne(`${IMPORT_URL}/analyze`).flush({
      rows: 1,
      columns: ['nombre', 'direccion'].map((name) => ({
        header: name,
        name,
        target: name,
        assigned: false,
        samples: [],
        values: [],
        moreValues: false,
      })),
      missing: [],
      ready: true,
      proposal: { columns: { nombre: 'nombre', direccion: 'direccion' }, values: {} },
    });
    await settle();
    context.http
      .expectOne(
        (request) => request.url === IMPORT_URL && request.params.get('validateOnly') === 'true',
      )
      .flush({ rows: 1, imported: 0, errors: [] });
    await settle();
    expect(textOf(element)).toContain('suscriptores.csv está bien: 1 suscriptor para importar');

    button('Importar')?.click();
    context.http
      .expectOne(
        (request) => request.url === IMPORT_URL && request.params.get('validateOnly') === 'false',
      )
      .flush({ rows: 1, imported: 1, errors: [] });
    await settle();
    expect(textOf(element)).toContain('Se importaron 1 suscriptores');
    expect(element.querySelector('a[href="/suscriptores"]')).not.toBeNull();
  });

  it('descarga la plantilla', async () => {
    const names: string[] = [];
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:file', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });

    button('Descargar plantilla')?.click();
    context.http.expectOne(`${IMPORT_URL}/template`).flush(new Blob(['csv']));
    button('Descargar plantilla')?.click();
    context.http
      .expectOne(`${IMPORT_URL}/template`)
      .flush(new Blob(), { status: 500, statusText: 'Server Error' });
    await settle();

    expect(names).toEqual(['plantilla-suscriptores.csv']);
  });
});
