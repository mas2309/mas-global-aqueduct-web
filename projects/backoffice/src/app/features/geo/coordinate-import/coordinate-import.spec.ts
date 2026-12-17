import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestRequest } from '@angular/common/http/testing';
import { access, authResponse } from '../../../../testing/fixtures';
import { PageTestContext, settle, setUpPage, textOf } from '../../../../testing/setup';
import { Notifier } from '../../../core/ui/notifier';
import { GeoMap, MapPoint } from '../geo-map/geo-map';
import { LatLon } from '../geo-utils';
import {
  CoordinateImportReview,
  CoordinateImportRow,
  CoordinateSystemOption,
  LOCATION_IMPORTS_URL,
} from './coordinate-import.models';
import { CoordinateImport, ROW_COLORS } from './coordinate-import';

/** Leaflet no se dibuja en jsdom: las pruebas usan este mapa falso, con las mismas entradas y salidas. */
@Component({ selector: 'aq-geo-map', template: '' })
class FakeGeoMap {
  static last?: FakeGeoMap;
  readonly points = input<MapPoint[]>([]);
  readonly selectedId = input<string | null>(null);
  readonly placing = input(false);
  readonly draft = input<LatLon | null>(null);
  readonly pointSelected = output<string>();
  readonly placed = output<LatLon>();

  constructor() {
    FakeGeoMap.last = this;
  }
}

const SYSTEMS: CoordinateSystemOption[] = [
  { epsg: 4326, label: 'WGS84 (GPS)', geographic: true },
  { epsg: 9377, label: 'MAGNA-SIRGAS Origen Nacional (CTM12)', geographic: false },
  { epsg: 3116, label: 'MAGNA-SIRGAS Colombia Bogotá', geographic: false },
];

function row(overrides: Partial<CoordinateImportRow> = {}): CoordinateImportRow {
  return {
    line: 2,
    key: 'MED-070000',
    status: 'READY',
    message: null,
    propertyId: 'p1',
    subscriberName: 'Hernán Cubillos',
    latitude: 4.92431,
    longitude: -73.833087,
    replaces: null,
    ...overrides,
  };
}

function review(overrides: Partial<CoordinateImportReview> = {}): CoordinateImportReview {
  return {
    format: 'CSV',
    key: 'METER',
    availableKeys: ['METER', 'LEGACY_CODE'],
    system: SYSTEMS[0],
    systemRequired: false,
    counts: { READY: 2, OUTLIER: 1, KEEPS_EXISTING: 1, SWAPPED: 1 },
    rows: [
      row(),
      row({
        line: 3,
        key: 'MED-070007',
        propertyId: 'p2',
        latitude: 4.92795,
        longitude: -73.83084,
      }),
      row({
        line: 4,
        key: 'MED-070014',
        status: 'OUTLIER',
        message: 'Queda a 30 km del resto de los puntos: revisa si es del municipio',
        latitude: 4.6583,
        longitude: -74.0757,
      }),
      row({
        line: 5,
        key: 'MED-070021',
        status: 'KEEPS_EXISTING',
        message: 'Ya tiene una ubicación tomada con GPS en campo: se conserva',
        replaces: 'FIELD_GPS',
      }),
      row({
        line: 6,
        key: 'MED-070028',
        status: 'SWAPPED',
        message: 'La latitud y la longitud están invertidas',
        latitude: null,
        longitude: null,
      }),
    ],
    ...overrides,
  };
}

describe('CoordinateImport', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<CoordinateImport>;
  let element: HTMLElement;
  let notifier: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    apiError: ReturnType<typeof vi.fn>;
  };

  afterEach(() => context.http.verify());

  async function open(): Promise<void> {
    notifier = { success: vi.fn(), error: vi.fn(), apiError: vi.fn() };
    TestBed.overrideComponent(CoordinateImport, {
      remove: { imports: [GeoMap] },
      add: { imports: [FakeGeoMap] },
    });
    context = setUpPage({
      session: authResponse({ organization: access({ role: 'ORG_ADMIN' }) }),
      providers: [{ provide: Notifier, useValue: notifier }],
    });
    fixture = TestBed.createComponent(CoordinateImport);
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(`${LOCATION_IMPORTS_URL}/systems`).flush(SYSTEMS);
    await settle();
  }

  async function chooseFile(name = 'coordenadas.csv'): Promise<void> {
    const picker = element.querySelector<HTMLInputElement>('input[type=file]')!;
    Object.defineProperty(picker, 'files', {
      value: [new File(['medidor;latitud;longitud'], name)],
      configurable: true,
    });
    picker.dispatchEvent(new Event('change'));
    await settle();
  }

  function expectPost(url: string): TestRequest {
    const request = context.http.expectOne((candidate) => candidate.url === url);
    expect(request.request.method).toBe('POST');
    expect((request.request.body as FormData).get('file')).toBeInstanceOf(File);
    return request;
  }

  async function answer(request: TestRequest, body: CoordinateImportReview): Promise<void> {
    request.flush(body);
    await settle();
  }

  function button(text: string): HTMLButtonElement {
    const found = [...element.querySelectorAll<HTMLButtonElement>('button, a')].find((candidate) =>
      textOf(candidate).includes(text),
    );
    if (!found) {
      throw new Error(`Button not found: ${text}`);
    }
    return found as HTMLButtonElement;
  }

  function checkbox(text: string): HTMLInputElement {
    const field = [...element.querySelectorAll('mat-checkbox')].find((candidate) =>
      textOf(candidate as HTMLElement).includes(text),
    );
    if (!field) {
      throw new Error(`Checkbox not found: ${text}`);
    }
    return field.querySelector('input')!;
  }

  function select(label: string): HTMLSelectElement {
    const field = [...element.querySelectorAll('mat-form-field')].find((candidate) =>
      textOf(candidate as HTMLElement).includes(label),
    );
    if (!field) {
      throw new Error(`Select not found: ${label}`);
    }
    return field.querySelector('select')!;
  }

  async function change(target: HTMLSelectElement, value: string): Promise<void> {
    target.value = value;
    target.dispatchEvent(new Event('change'));
    await settle();
  }

  it('revisa el archivo: resume cada estado, pone los puntos en el mapa y lista lo que hay que revisar', async () => {
    await open();
    await chooseFile();

    const request = expectPost(`${LOCATION_IMPORTS_URL}/review`);
    expect(request.request.params.get('replaceExisting')).toBe('false');
    expect(request.request.params.has('system')).toBe(false);
    expect(request.request.params.has('key')).toBe(false);
    await answer(request, review());

    const text = textOf(element);
    expect(text).toContain('5 filas en WGS84 (GPS), buscando el predio por medidor');
    expect(text).toContain('2 Listas para cargar');
    expect(text).toContain('1 Lejos de los demás puntos');
    expect(text).toContain('1 Latitud y longitud invertidas');
    // Las listas, las lejanas y las que conservan su ubicación, cada una con su color; las invertidas no se ubican
    expect(FakeGeoMap.last!.points().map((point) => [point.id, point.color])).toEqual([
      ['2', ROW_COLORS.READY],
      ['3', ROW_COLORS.READY],
      ['4', ROW_COLORS.OUTLIER],
      ['5', ROW_COLORS.KEEPS_EXISTING],
    ]);
    const problems = [...element.querySelectorAll('tbody tr')].map((tr) =>
      textOf(tr as HTMLElement),
    );
    expect(problems).toHaveLength(3);
    expect(problems[2]).toContain('MED-070028');
    expect(problems[2]).toContain('La latitud y la longitud están invertidas');
    expect(button('Cargar 2 ubicaciones').disabled).toBe(false);
  });

  it('carga también las lejanas si se pide, y muestra cuántas se guardaron', async () => {
    await open();
    await chooseFile();
    await answer(expectPost(`${LOCATION_IMPORTS_URL}/review`), review());

    checkbox('Cargar también los 1 puntos').click();
    await settle();
    button('Cargar 3 ubicaciones').click();
    await settle();

    const request = expectPost(LOCATION_IMPORTS_URL);
    expect(request.request.params.get('includeOutliers')).toBe('true');
    await answer(request, review({ loaded: 3 }));

    expect(notifier.success).toHaveBeenCalledWith('Se cargaron 3 ubicaciones');
    expect(textOf(element)).toContain('Se cargaron 3 ubicaciones');
    expect(textOf(element)).toContain('3 filas quedaron sin cargar o para revisar');
    expect(button('Ver en el mapa').getAttribute('href')).toBe('/mapa');

    button('Cargar otro archivo').click();
    await settle();
    expect(element.querySelector('input[type=file]')).not.toBeNull();
  });

  it('pide el sistema cuando las coordenadas están en metros sin zona, y ofrece solo los de metros', async () => {
    await open();
    await chooseFile('zona.csv');
    await answer(
      expectPost(`${LOCATION_IMPORTS_URL}/review`),
      review({ system: null, systemRequired: true, counts: {}, rows: [] }),
    );

    expect(textOf(element)).toContain('el archivo no dice de qué zona');
    const systems = select('Sistema de coordenadas');
    expect([...systems.options].map((option) => option.value)).toEqual(['', '9377', '3116']);
    expect(element.querySelector('table')).toBeNull();

    await change(systems, '3116');
    const request = expectPost(`${LOCATION_IMPORTS_URL}/review`);
    expect(request.request.params.get('system')).toBe('3116');
    await answer(request, review({ system: SYSTEMS[2] }));
    expect(textOf(element)).not.toContain('el archivo no dice de qué zona');
  });

  it('avisa si la zona elegida deja la mayoría de puntos lejos del resto', async () => {
    await open();
    await chooseFile();
    await answer(
      expectPost(`${LOCATION_IMPORTS_URL}/review`),
      review({ system: SYSTEMS[2], counts: { READY: 1, OUTLIER: 4 } }),
    );

    expect(textOf(element)).toContain('Casi siempre es otra zona');
  });

  it('vuelve a revisar al cambiar la clave o al pedir reemplazar lo tomado en campo', async () => {
    await open();
    await chooseFile();
    await answer(expectPost(`${LOCATION_IMPORTS_URL}/review`), review());

    await change(select('Encontrar el predio por'), 'LEGACY_CODE');
    let request = expectPost(`${LOCATION_IMPORTS_URL}/review`);
    expect(request.request.params.get('key')).toBe('LEGACY_CODE');
    await answer(request, review({ key: 'LEGACY_CODE' }));
    expect(textOf(element)).toContain('buscando el predio por código anterior');

    checkbox('Reemplazar ubicaciones').click();
    await settle();
    request = expectPost(`${LOCATION_IMPORTS_URL}/review`);
    expect(request.request.params.get('replaceExisting')).toBe('true');
    expect(request.request.params.get('key')).toBe('LEGACY_CODE');
    await answer(request, review());
  });

  it('explica por qué no se pudo revisar el archivo', async () => {
    await open();
    await chooseFile();

    expectPost(`${LOCATION_IMPORTS_URL}/review`).flush(
      { title: 'Business rule' },
      { status: 422, statusText: 'Unprocessable Content' },
    );
    await settle();

    expect(notifier.apiError).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        422: expect.stringContaining('una columna para encontrar el predio'),
      }),
    );
    expect(element.querySelector('table')).toBeNull();
  });
});
