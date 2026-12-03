import { TestRequest } from '@angular/common/http/testing';
import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { PageTestContext, settle, setUpPage, textOf } from '../../../../testing/setup';
import { ImportResult } from '../subscriber.models';
import { ImportAssistant } from './import-assistant';
import {
  ColumnAnalysis,
  columnLabel,
  ImportAnalysis,
  ImportColumns,
  ImportMapping,
} from './import-assistant.models';

@Component({
  imports: [ImportAssistant],
  template: `<aq-import-assistant
    kind="subscribers"
    one="suscriptor"
    many="suscriptores"
    fileLabel="Archivo de suscriptores"
    unreadable="No pudimos leer el archivo de prueba."
    forbidden="Solo el administrador importa."
    doneLink="/suscriptores"
    doneLinkLabel="Ver suscriptores"
  />`,
})
class Host {}

const BASE = '/api/v1/imports/subscribers';

const CATALOG: ImportColumns = {
  columns: [
    { name: 'codigo_anterior', options: [] },
    { name: 'nombre', options: [] },
    { name: 'direccion', options: [] },
    { name: 'uso', options: ['residencial', 'comercial', 'industrial', 'oficial', 'especial'] },
    { name: 'servicio', options: ['acueducto', 'aseo'] },
  ],
  requiredGroups: [['nombre'], ['direccion']],
};

function column(
  name: string,
  target: string | null,
  extra: Partial<ColumnAnalysis> = {},
): ColumnAnalysis {
  return {
    header: name,
    name,
    target,
    assigned: false,
    samples: [],
    values: [],
    moreValues: false,
    ...extra,
  };
}

function analysis(columns: ColumnAnalysis[], ready: boolean, values = {}): ImportAnalysis {
  const proposal: ImportMapping = {
    columns: Object.fromEntries(columns.map((c) => [c.name, c.target ?? ''])),
    values,
  };
  return { rows: 3, columns, missing: [], ready, proposal };
}

describe('ImportAssistant', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<Host>;
  let element: HTMLElement;
  const file = new File(['x'], 'usuarios.xlsx');

  beforeEach(async () => {
    context = setUpPage();
    fixture = TestBed.createComponent(Host);
    element = fixture.nativeElement;
    await settle();
  });

  afterEach(() => {
    context.http.verify();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  function choose(): void {
    const input = element.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  function button(label: string): HTMLButtonElement | undefined {
    return [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      textOf(candidate).includes(label),
    );
  }

  function select(label: string): HTMLSelectElement {
    const found = element.querySelector<HTMLSelectElement>(`select[aria-label="${label}"]`);
    if (!found) {
      throw new Error(`No select ${label}`);
    }
    return found;
  }

  function pick(label: string, value: string): void {
    const target = select(label);
    target.value = value;
    target.dispatchEvent(new Event('change'));
  }

  async function mappingOf(request: TestRequest): Promise<ImportMapping> {
    const body = request.request.body as FormData;
    expect(body.get('file')).toBe(file);
    return JSON.parse(await (body.get('mapping') as Blob).text()) as ImportMapping;
  }

  function upload(validateOnly: boolean): TestRequest {
    return context.http.expectOne(
      (candidate) =>
        candidate.url === BASE && candidate.params.get('validateOnly') === String(validateOnly),
    );
  }

  async function start(first: ImportAnalysis): Promise<void> {
    choose();
    context.http.expectOne(`${BASE}/columns`).flush(CATALOG);
    const analyze = context.http.expectOne(`${BASE}/analyze`);
    expect((analyze.request.body as FormData).get('mapping')).toBeNull();
    analyze.flush(first);
    await settle();
  }

  it('una celda con varios servicios se propone como la lista y se conserva', async () => {
    const servicios = column('servicios', 'servicio', {
      header: 'Servicios',
      values: [
        { value: 'Agua y aseo', rows: 2, suggestion: 'acueducto, aseo' },
        { value: 'Agua', rows: 1, suggestion: 'acueducto' },
      ],
    });
    const columns = [column('nombre', 'nombre'), column('direccion', 'direccion'), servicios];
    await start(analysis(columns, false));
    context.http
      .expectOne(`${BASE}/assist`)
      .flush({ analysis: analysis(columns, false), assisted: false, questions: [] });
    await settle();
    button('Continuar')?.click();
    context.http.expectOne(`${BASE}/analyze`).flush(analysis(columns, false));
    await settle();

    const both = select('Servicio de Agua y aseo');
    expect(both.value).toBe('acueducto, aseo');
    expect([...both.options].map((option) => option.value)).toEqual([
      '',
      'acueducto, aseo',
      'acueducto',
      'aseo',
    ]);
    expect(select('Servicio de Agua').options).toHaveLength(3);
    button('Revisar')?.click();
    expect((await mappingOf(upload(true))).values).toEqual({
      servicio: { 'Agua y aseo': 'acueducto, aseo', Agua: 'acueducto' },
    });
  });

  it('un archivo como la plantilla va directo a la revisión, sin asistente, y se importa', async () => {
    await start(analysis([column('nombre', 'nombre'), column('direccion', 'direccion')], true));

    const review = upload(true);
    expect(await mappingOf(review)).toEqual({
      columns: { nombre: 'nombre', direccion: 'direccion' },
      values: {},
      fixed: {},
    });
    review.flush({ rows: 3, imported: 0, errors: [] } satisfies ImportResult);
    await settle();
    expect(textOf(element)).toContain('usuarios.xlsx está bien: 3 suscriptores para importar');

    button('Importar')?.click();
    upload(false).flush({ rows: 3, imported: 3, errors: [] });
    await settle();

    expect(textOf(element)).toContain('Se importaron 3 suscriptores');
    expect(document.body.textContent).toContain('3 suscriptores importados');
    expect(element.querySelector('a[href="/suscriptores"]')).not.toBeNull();
  });

  it('pide ayuda al asistente si falta algo, y la persona ajusta columnas y valores', async () => {
    await start(
      analysis(
        [column('usuario', null), column('nombre', 'nombre'), column('clase', 'uso')],
        false,
      ),
    );
    const clase = column('clase', 'uso', {
      header: 'Clase',
      values: [
        { value: 'Res', rows: 2, suggestion: 'residencial' },
        { value: 'Rural', rows: 1, suggestion: null },
      ],
    });
    context.http.expectOne(`${BASE}/assist`).flush({
      analysis: analysis(
        [
          column('usuario', 'nombre', { header: 'Usuario', samples: ['Ana', 'Luis'] }),
          column('nombre', 'direccion', { header: 'Nombre' }),
          clase,
        ],
        false,
      ),
      assisted: true,
      questions: ['¿«Nombre» trae la dirección?'],
    });
    await settle();

    let text = textOf(element);
    expect(text).toContain('¿Qué es cada columna de usuarios.xlsx?');
    expect(text).toContain('El asistente tiene dudas');
    expect(text).toContain('¿«Nombre» trae la dirección?');
    expect(text).toContain('Propuesta con ayuda del asistente');
    expect(text).toContain('Ana · Luis');
    expect(select('Dato de la columna Usuario').value).toBe('nombre');
    expect(select('Dato de la columna Nombre').value).toBe('direccion');

    // Sin dirección no se puede seguir
    pick('Dato de la columna Nombre', '');
    await settle();
    expect(textOf(element)).toContain('Falta asignar: Dirección.');
    expect(button('Continuar')?.disabled).toBe(true);

    // Elegir «Nombre» en otra columna la quita de la primera
    pick('Dato de la columna Nombre', 'nombre');
    await settle();
    expect(select('Dato de la columna Usuario').value).toBe('');
    pick('Dato de la columna Usuario', 'direccion');
    await settle();
    expect(button('Continuar')?.disabled).toBe(false);

    button('Continuar')?.click();
    const analyze = context.http.expectOne(`${BASE}/analyze`);
    expect((await mappingOf(analyze)).columns).toEqual({
      usuario: 'direccion',
      nombre: 'nombre',
      clase: 'uso',
    });
    analyze.flush(
      analysis([column('usuario', 'direccion'), column('nombre', 'nombre'), clase], false),
    );
    await settle();

    text = textOf(element);
    expect(text).toContain('¿Qué es cada valor?');
    expect(text).toContain('Uso (columna «Clase»)');
    expect(select('Uso de Res').value).toBe('residencial');
    expect(text).toContain('1 valor queda sin equivalencia');
    pick('Uso de Rural', 'residencial');
    await settle();
    expect(textOf(element)).not.toContain('sin equivalencia: sus filas');

    button('Revisar')?.click();
    const review = upload(true);
    expect((await mappingOf(review)).values).toEqual({
      uso: { Res: 'residencial', Rural: 'residencial' },
    });
    review.flush({
      rows: 3,
      imported: 0,
      errors: [{ line: 4, message: 'Falta el estrato: es obligatorio en predios residenciales' }],
    });
    await settle();

    text = textOf(element);
    expect(text).toContain('usuarios.xlsx tiene 1 error: no se importó nada');
    expect(text).toContain('Falta el estrato');
    expect(button('Importar')).toBeUndefined();

    const names: string[] = [];
    vi.stubGlobal('URL', { createObjectURL: () => 'blob:file', revokeObjectURL: () => undefined });
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
      this: HTMLAnchorElement,
    ) {
      names.push(this.download);
    });
    button('Descargar revisión')?.click();
    const download = context.http.expectOne(`${BASE}/review`);
    expect((await mappingOf(download)).columns['usuario']).toBe('direccion');
    download.flush(new Blob(['csv']));
    await settle();
    expect(names).toEqual(['revision-suscriptores.csv']);

    button('Ajustar columnas')?.click();
    await settle();
    expect(textOf(element)).toContain('¿Qué es cada columna');
  });

  it('un dato que el archivo no trae se llena con el mismo valor para todas las filas', async () => {
    await start(analysis([column('suscriptor', 'nombre'), column('zona_ruta', 'sector')], false));
    context.http.expectOne(`${BASE}/assist`).flush({
      analysis: analysis([column('suscriptor', 'nombre'), column('zona_ruta', 'sector')], false),
      assisted: false,
      questions: [],
    });
    await settle();

    expect(textOf(element)).toContain('Datos que el archivo no trae');
    expect(textOf(element)).toContain('Falta asignar: Dirección.');
    const address = element.querySelector<HTMLInputElement>(
      'input[aria-label="Dirección para todas las filas"]',
    )!;
    address.value = '  Vereda El Llano ';
    address.dispatchEvent(new Event('input'));
    await settle();
    expect(textOf(element)).not.toContain('Falta asignar');

    button('Continuar')?.click();
    const analyze = context.http.expectOne(`${BASE}/analyze`);
    expect((await mappingOf(analyze)).fixed).toEqual({ direccion: 'Vereda El Llano' });
    analyze.flush({
      ...analysis([column('suscriptor', 'nombre'), column('zona_ruta', 'sector')], true),
      proposal: {
        columns: { suscriptor: 'nombre', zona_ruta: 'sector' },
        values: {},
        fixed: { direccion: 'Vereda El Llano' },
      },
    });
    await settle();
    const review = upload(true);
    expect((await mappingOf(review)).fixed).toEqual({ direccion: 'Vereda El Llano' });
    review.flush({ rows: 3, imported: 0, errors: [] });
    await settle();
    expect(textOf(element)).toContain('3 suscriptores para importar');

    button('Importar')?.click();
    const save = upload(false);
    expect((await mappingOf(save)).fixed).toEqual({ direccion: 'Vereda El Llano' });
    save.flush({ rows: 3, imported: 3, errors: [] });
    await settle();
    expect(textOf(element)).toContain('Se importaron 3 suscriptores');
  });

  it('si una columna del archivo trae el dato, el valor fijo ya no se envía', async () => {
    await start(
      analysis([column('suscriptor', 'nombre'), column('zona_ruta', 'sector')], false, {}),
    );
    context.http.expectOne(`${BASE}/assist`).flush({
      analysis: analysis([column('suscriptor', 'nombre'), column('zona_ruta', 'sector')], false),
      assisted: false,
      questions: [],
    });
    await settle();
    const address = element.querySelector<HTMLInputElement>(
      'input[aria-label="Dirección para todas las filas"]',
    )!;
    address.value = 'Vereda El Llano';
    address.dispatchEvent(new Event('input'));
    pick('Dato de la columna zona_ruta', 'direccion');
    await settle();

    expect(element.querySelector('input[aria-label="Dirección para todas las filas"]')).toBeNull();
    button('Continuar')?.click();
    const analyze = context.http.expectOne(`${BASE}/analyze`);
    const mapping = await mappingOf(analyze);
    expect(mapping.fixed).toEqual({});
    expect(mapping.columns['zona_ruta']).toBe('direccion');
    analyze.flush(
      analysis([column('suscriptor', 'nombre'), column('zona_ruta', 'direccion')], true),
    );
    await settle();
    upload(true).flush({ rows: 3, imported: 0, errors: [] });
    await settle();
  });

  it('sin columnas con opciones pasa de las columnas a la revisión', async () => {
    await start(analysis([column('nombre', 'nombre'), column('dir', 'direccion')], true));
    expect(textOf(element)).toContain('¿Qué es cada columna');
    expect(textOf(element)).not.toContain('El asistente tiene dudas');

    button('Continuar')?.click();
    context.http
      .expectOne(`${BASE}/analyze`)
      .flush(analysis([column('nombre', 'nombre'), column('dir', 'direccion')], true));
    await settle();

    const errors = Array.from({ length: 120 }, (_, i) => ({ line: i + 2, message: `Error ${i}` }));
    upload(true).flush({ rows: 120, imported: 0, errors });
    await settle();
    const text = textOf(element);
    expect(text).toContain('tiene 120 errores');
    expect(text).toContain('Se muestran los primeros 100');
    expect(element.querySelectorAll('.errors tbody tr')).toHaveLength(100);
  });

  it('explica cuando el archivo no se puede leer o el rol no alcanza', async () => {
    choose();
    context.http.expectOne(`${BASE}/columns`).flush(CATALOG);
    context.http
      .expectOne(`${BASE}/analyze`)
      .flush({ status: 400 }, { status: 400, statusText: 'Bad Request' });
    await settle();
    expect(document.body.textContent).toContain('No pudimos leer el archivo de prueba.');

    // El catálogo ya se tiene: no se vuelve a pedir
    choose();
    context.http
      .expectOne(`${BASE}/analyze`)
      .flush({ status: 403 }, { status: 403, statusText: 'Forbidden' });
    await settle();
    expect(document.body.textContent).toContain('Solo el administrador importa.');
  });

  it('nombra las columnas de la carga con tildes', () => {
    expect(columnLabel('codigo_anterior')).toBe('Código anterior');
    expect(columnLabel('otra_cosa')).toBe('otra cosa');
  });
});
