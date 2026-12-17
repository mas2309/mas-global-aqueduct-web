import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { access, authResponse } from '../../../../testing/fixtures';
import { click, PageTestContext, settle, setUpPage, textOf, type } from '../../../../testing/setup';
import { OrganizationRole } from '../../../core/auth/auth.models';
import { Notifier } from '../../../core/ui/notifier';
import { GeoMap, MapPoint } from '../geo-map/geo-map';
import { LatLon } from '../geo-utils';
import { GEO_SETTINGS_URL, ServicePoint, SERVICE_POINTS_URL } from '../geo.models';
import { ServicePointsMap } from './service-points-map';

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

function point(overrides: Partial<ServicePoint> = {}): ServicePoint {
  return {
    propertyId: 'p1',
    subscriberId: 's1',
    subscriberCode: 101,
    subscriberName: 'María Gómez',
    address: 'Calle 5 # 3-20',
    sector: 'Centro',
    propertyCode: 5001,
    legacyCode: null,
    meterSerial: 'MED-001',
    location: {
      latitude: 4.9295,
      longitude: -73.8323,
      accuracyMeters: 6,
      source: 'FIELD_GPS',
      capturedAt: '2026-12-10T14:30:00Z',
      capturedBy: 'u1',
      hasPhoto: false,
    },
    ...overrides,
  };
}

const POINTS: ServicePoint[] = [
  point(),
  point({
    propertyId: 'p2',
    subscriberCode: 102,
    subscriberName: 'Pedro Ruiz',
    address: 'Vereda Chaleche, finca El Roble',
    meterSerial: null,
    location: null,
  }),
  point({
    propertyId: 'p3',
    subscriberCode: 103,
    subscriberName: 'Ana Peña',
    address: 'Carrera 2 # 4-10',
    location: { ...point().location!, accuracyMeters: 35, latitude: 4.93, longitude: -73.833 },
  }),
];

describe('ServicePointsMap', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<ServicePointsMap>;
  let element: HTMLElement;
  let notifier: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    apiError: ReturnType<typeof vi.fn>;
  };

  afterEach(() => context.http.verify());

  async function open(role: OrganizationRole = 'OPERATOR', points = POINTS): Promise<void> {
    notifier = { success: vi.fn(), error: vi.fn(), apiError: vi.fn() };
    // Antes de crear el módulo de pruebas: después ya no se puede
    TestBed.overrideComponent(ServicePointsMap, {
      remove: { imports: [GeoMap] },
      add: { imports: [FakeGeoMap] },
    });
    context = setUpPage({
      session: authResponse({ organization: access({ role }) }),
      providers: [{ provide: Notifier, useValue: notifier }],
    });
    fixture = TestBed.createComponent(ServicePointsMap);
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(SERVICE_POINTS_URL).flush(points);
    context.http
      .expectOne(GEO_SETTINGS_URL)
      .flush({ enabled: true, trackRuns: false, requireMeterPhoto: true, minAccuracyMeters: 10 });
    await settle();
  }

  function listItem(text: string): HTMLButtonElement {
    const item = [...element.querySelectorAll<HTMLButtonElement>('.item')].find((button) =>
      textOf(button).includes(text),
    );
    if (!item) {
      throw new Error(`List item not found: ${text}`);
    }
    return item;
  }

  function button(text: string): HTMLButtonElement {
    const found = [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      textOf(candidate).includes(text),
    );
    if (!found) {
      throw new Error(`Button not found: ${text}`);
    }
    return found;
  }

  it('ofrece importar coordenadas solo al administrador', async () => {
    await open('ORG_ADMIN');
    const link = [...element.querySelectorAll('a')].find((anchor) =>
      textOf(anchor).includes('Importar coordenadas'),
    );
    expect(link?.getAttribute('href')).toBe('/mapa/importar');
  });

  it('no ofrece importar coordenadas al operador', async () => {
    await open();
    expect(textOf(element)).not.toContain('Importar coordenadas');
  });

  it('resume cuántos están ubicados y pone en el mapa solo los ubicados', async () => {
    await open();

    expect(textOf(element)).toContain('2 de 3 predios ubicados · 1 sin ubicar');
    const mapPoints = FakeGeoMap.last!.points();
    expect(mapPoints.map((mapPoint) => mapPoint.id)).toEqual(['p1', 'p3']);
    // GPS con buena precisión en verde; con precisión baja, en naranja
    expect(mapPoints[0].color).toBe('#2e7d32');
    expect(mapPoints[1].color).toBe('#ef6c00');
  });

  it('busca sin tildes y filtra los que faltan por ubicar', async () => {
    await open();

    type(element, 'input[placeholder^="Nombre"]', 'pena');
    await settle();
    expect(element.querySelectorAll('.item').length).toBe(1);
    expect(textOf(element.querySelector('.list')!)).toContain('Ana Peña');

    type(element, 'input[placeholder^="Nombre"]', '');
    element.querySelector<HTMLButtonElement>('mat-slide-toggle button')!.click();
    await settle();
    expect(element.querySelectorAll('.item').length).toBe(1);
    expect(textOf(element.querySelector('.list')!)).toContain('Pedro Ruiz');
  });

  it('el detalle avisa la precisión baja y trae el historial', async () => {
    await open();

    listItem('Ana Peña').click();
    await settle();
    expect(textOf(element)).toContain('GPS en campo · ± 35 m');
    expect(textOf(element)).toContain('Precisión baja: se pide ± 10 m');

    button('Historial').click();
    context.http.expectOne(`${SERVICE_POINTS_URL}/p3/location/history`).flush([
      {
        latitude: 4.93,
        longitude: -73.833,
        accuracyMeters: 35,
        source: 'FIELD_GPS',
        capturedAt: '2026-12-10T14:30:00Z',
        capturedBy: 'u1',
        recordedAt: '2026-12-10T14:31:00Z',
      },
    ]);
    await settle();
    expect(textOf(element.querySelector('.history')!)).toContain('GPS en campo · ± 35 m');
  });

  it('pide la foto del medidor con la sesión cuando el punto la tiene', async () => {
    await open('OPERATOR', [point({ location: { ...point().location!, hasPhoto: true } })]);

    listItem('María Gómez').click();
    await settle();
    const request = context.http.expectOne((candidate) =>
      candidate.url.startsWith(`${SERVICE_POINTS_URL}/p1/photo`),
    );
    expect(request.request.responseType).toBe('blob');
    request.flush(new Blob(['jpg'], { type: 'image/jpeg' }));
    await settle();
  });

  it('la oficina mueve el punto en el mapa y lo guarda como ajuste manual', async () => {
    await open();
    listItem('María Gómez').click();
    await settle();

    button('Mover en el mapa').click();
    await settle();
    expect(FakeGeoMap.last!.placing()).toBe(true);
    // Arranca donde estaba
    expect(FakeGeoMap.last!.draft()).toEqual({ latitude: 4.9295, longitude: -73.8323 });

    FakeGeoMap.last!.placed.emit({ latitude: 4.93050001, longitude: -73.8323 });
    await settle();
    expect(textOf(element)).toContain('Se mueve 111 m de donde estaba');

    button('Guardar ubicación').click();
    const request = context.http.expectOne(`${SERVICE_POINTS_URL}/p1/location`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      latitude: 4.9305,
      longitude: -73.8323,
      source: 'MANUAL',
    });
    request.flush(
      point({
        location: {
          ...point().location!,
          latitude: 4.9305,
          source: 'MANUAL',
          accuracyMeters: null,
        },
      }),
    );
    await settle();

    expect(notifier.success).toHaveBeenCalledWith('Ubicación guardada');
    expect(FakeGeoMap.last!.placing()).toBe(false);
    expect(textOf(element)).toContain('Ajustada en oficina');
    expect(FakeGeoMap.last!.points()[0].color).toBe('#1565c0');
  });

  it('ubica un predio escribiendo las coordenadas y no envía uno fuera de Colombia', async () => {
    await open();
    listItem('Pedro Ruiz').click();
    await settle();
    button('Ubicar en el mapa').click();
    await settle();

    expect(button('Guardar ubicación').disabled).toBe(true);
    // Coma decimal, como se escribe en Colombia
    type(element, '.edit .row mat-form-field:first-child input', '4,9301');
    type(element, '.edit .row mat-form-field:last-child input', '-73,8317');
    button('Ver en el mapa').click();
    await settle();
    expect(FakeGeoMap.last!.draft()).toEqual({ latitude: 4.9301, longitude: -73.8317 });

    // Latitud y longitud invertidas
    type(element, '.edit .row mat-form-field:first-child input', '-73.8317');
    type(element, '.edit .row mat-form-field:last-child input', '4.9301');
    button('Ver en el mapa').click();
    await settle();
    button('Guardar ubicación').click();
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining('fuera de Colombia'));

    type(element, '.edit .row mat-form-field:first-child input', 'norte');
    button('Ver en el mapa').click();
    expect(notifier.error).toHaveBeenCalledWith(expect.stringContaining('grados decimales'));
  });

  it('la consulta ve el mapa pero no mueve puntos', async () => {
    await open('VIEWER');
    listItem('María Gómez').click();
    await settle();

    expect(textOf(element)).not.toContain('Mover en el mapa');
    FakeGeoMap.last!.placed.emit({ latitude: 4.93, longitude: -73.83 });
    await settle();
    expect(FakeGeoMap.last!.draft()).toBeNull();
  });

  it('seleccionar un punto en el mapa lo muestra en el detalle', async () => {
    await open();

    FakeGeoMap.last!.pointSelected.emit('p3');
    await settle();
    expect(textOf(element.querySelector('.detail')!)).toContain('103 · Ana Peña');
    expect(FakeGeoMap.last!.selectedId()).toBe('p3');
    click(element, '.item');
    await settle();
    expect(textOf(element.querySelector('.detail')!)).toContain('101 · María Gómez');
  });
});
