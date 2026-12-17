import { CdkDragDrop } from '@angular/cdk/drag-drop';
import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';
import { access, authResponse } from '../../../../testing/fixtures';
import { PageTestContext, settle, setUpPage, textOf, type } from '../../../../testing/setup';
import { OrganizationRole } from '../../../core/auth/auth.models';
import { Notifier } from '../../../core/ui/notifier';
import { GeoMap, MapArea, MapPoint } from '../geo-map/geo-map';
import { LatLon } from '../geo-utils';
import { ServicePoint } from '../geo.models';
import {
  READING_ROUTES_URL,
  ReadingRoute,
  RouteStop,
} from '../reading-routes/reading-routes.models';
import { routeBookCsv } from './route-book';
import { RouteDetail } from './route-detail';

/** Leaflet no se dibuja en jsdom: las pruebas usan este mapa falso, con las mismas entradas y salidas. */
@Component({ selector: 'aq-geo-map', template: '' })
class FakeGeoMap {
  static last?: FakeGeoMap;
  readonly points = input<MapPoint[]>([]);
  readonly selectedId = input<string | null>(null);
  readonly placing = input(false);
  readonly draft = input<LatLon | null>(null);
  readonly path = input<LatLon[]>([]);
  readonly selectingArea = input(false);
  readonly pointSelected = output<string>();
  readonly placed = output<LatLon>();
  readonly areaSelected = output<MapArea>();

  constructor() {
    FakeGeoMap.last = this;
  }
}

const URL = `${READING_ROUTES_URL}/r1`;

function point(id: string, code: number, name: string, latitude: number | null): ServicePoint {
  return {
    propertyId: id,
    subscriberId: `s-${id}`,
    subscriberCode: code,
    subscriberName: name,
    address: `Calle ${code}`,
    sector: null,
    propertyCode: 5000 + code,
    legacyCode: `GUA-${code}`,
    meterSerial: `MED-${code}`,
    location:
      latitude === null
        ? null
        : {
            latitude,
            longitude: -73.83,
            accuracyMeters: null,
            source: 'IMPORT',
            capturedAt: '2026-12-10T14:30:00Z',
            capturedBy: 'u1',
            hasPhoto: false,
          },
  };
}

const ANA = point('a', 1, 'Ana', 4.932);
const BETO = point('b', 2, 'Beto', 4.93);
const CARLA = point('c', 3, 'Carla', null);
const ROUTE: ReadingRoute = {
  id: 'r1',
  name: 'R01 Centro',
  startLatitude: 4.929,
  startLongitude: -73.83,
  stops: 3,
  located: 2,
};

function stops(points: ServicePoint[]): RouteStop[] {
  return points.map((stop, index) => ({ sequence: index + 1, point: stop }));
}

interface Actions {
  drop: (event: Pick<CdkDragDrop<ServicePoint[]>, 'previousIndex' | 'currentIndex'>) => void;
}

describe('RouteDetail', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<RouteDetail>;
  let element: HTMLElement;
  let notifier: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    apiError: ReturnType<typeof vi.fn>;
  };

  afterEach(() => context.http.verify());

  async function open(
    role: OrganizationRole = 'OPERATOR',
    points = [ANA, BETO, CARLA],
  ): Promise<void> {
    notifier = { success: vi.fn(), error: vi.fn(), apiError: vi.fn() };
    TestBed.overrideComponent(RouteDetail, {
      remove: { imports: [GeoMap] },
      add: { imports: [FakeGeoMap] },
    });
    context = setUpPage({
      session: authResponse({ organization: access({ role }) }),
      providers: [
        { provide: Notifier, useValue: notifier },
        { provide: MatDialog, useValue: { open: () => ({ afterClosed: () => of(true) }) } },
      ],
    });
    fixture = TestBed.createComponent(RouteDetail);
    fixture.componentRef.setInput('id', 'r1');
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(URL).flush(ROUTE);
    context.http.expectOne(`${URL}/stops`).flush(stops(points));
    await settle();
  }

  const actions = () => fixture.componentInstance as unknown as Actions;
  /** Los nombres en el orden de la lista. */
  const listed = () =>
    [...element.querySelectorAll('.stops .item strong')].map(
      (item) => textOf(item as HTMLElement).split(' · ')[1],
    );

  function button(text: string): HTMLButtonElement {
    const found = [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      textOf(candidate).includes(text),
    );
    if (!found) {
      throw new Error(`Button not found: ${text}`);
    }
    return found;
  }

  it('lista la ruta en orden y la dibuja numerada, con la línea desde el inicio', async () => {
    await open();

    expect(textOf(element)).toContain('3 puntos · 2 con ubicación · recorrido en línea recta');
    expect(listed()).toEqual(['Ana', 'Beto', 'Carla']);
    const map = FakeGeoMap.last!;
    expect(map.points().map((mapPoint) => mapPoint.tag)).toEqual(['I', '1', '2']);
    // Inicio, Ana y Beto: Carla no tiene ubicación
    expect(map.path().length).toBe(3);
    expect(map.path()[0]).toEqual({ latitude: 4.929, longitude: -73.83 });
  });

  it('reordenar arrastrando deja el orden sin guardar hasta confirmarlo', async () => {
    await open();

    actions().drop({ previousIndex: 1, currentIndex: 0 });
    await settle();
    expect(listed()).toEqual(['Beto', 'Ana', 'Carla']);
    expect(textOf(element)).toContain('Orden sin guardar');

    button('Descartar').click();
    await settle();
    expect(listed()).toEqual(['Ana', 'Beto', 'Carla']);

    actions().drop({ previousIndex: 1, currentIndex: 0 });
    await settle();
    button('Guardar orden').click();
    const request = context.http.expectOne({ method: 'PUT', url: `${URL}/sequence` });
    expect(request.request.body).toEqual({ propertyIds: ['b', 'a', 'c'] });
    request.flush(stops([BETO, ANA, CARLA]));
    await settle();
    expect(textOf(element)).not.toContain('Orden sin guardar');
    expect(notifier.success).toHaveBeenCalledWith('Orden de visita guardado');
  });

  it('muestra el orden sugerido con la distancia antes y después, sin guardarlo', async () => {
    await open();

    button('Sugerir orden').click();
    context.http.expectOne({ method: 'POST', url: `${URL}/suggest-sequence` }).flush({
      order: ['b', 'a', 'c'],
      metersBefore: 1500,
      metersAfter: 320,
      unlocated: 1,
    });
    await settle();

    expect(textOf(element)).toContain('el recorrido pasa de 1,5 km a 320 m');
    expect(textOf(element)).toContain('Los 1 puntos sin ubicación quedan al final');
    expect(listed()).toEqual(['Beto', 'Ana', 'Carla']);
    expect(FakeGeoMap.last!.points().find((mapPoint) => mapPoint.id === 'b')?.tag).toBe('1');
    // Se ajusta antes de guardar: va lo que está en la lista
    actions().drop({ previousIndex: 2, currentIndex: 0 });
    await settle();
    button('Guardar orden').click();
    const request = context.http.expectOne({ method: 'PUT', url: `${URL}/sequence` });
    expect(request.request.body).toEqual({ propertyIds: ['c', 'b', 'a'] });
    request.flush(stops([CARLA, BETO, ANA]));
    await settle();
  });

  it('mueve el punto elegido a una posición y lo quita de la ruta', async () => {
    await open();

    [...element.querySelectorAll<HTMLButtonElement>('.stops .item')][2].click();
    await settle();
    expect(textOf(element)).toContain('Sin ubicar: no se puede ordenar por cercanía');
    type(element, 'input[inputmode="numeric"]', '9');
    button('Mover').click();
    expect(notifier.error).toHaveBeenCalledWith('Escribe una posición entre 1 y 3.');
    type(element, 'input[inputmode="numeric"]', '1');
    button('Mover').click();
    await settle();
    expect(listed()).toEqual(['Carla', 'Ana', 'Beto']);

    button('Quitar de la ruta').click();
    const request = context.http.expectOne({
      method: 'POST',
      url: `${READING_ROUTES_URL}/unassign`,
    });
    expect(request.request.body).toEqual({ propertyIds: ['c'] });
    request.flush(null);
    await settle();
    expect(listed()).toEqual(['Ana', 'Beto']);
  });

  it('agrega puntos sin ruta elegidos con un rectángulo en el mapa', async () => {
    await open();

    button('Agregar puntos').click();
    await settle();
    const near = point('n', 4, 'Nora', 4.931);
    const far = point('f', 5, 'Fabio', 5.2);
    context.http.expectOne(`${READING_ROUTES_URL}/unrouted`).flush([near, far]);
    await settle();
    expect(FakeGeoMap.last!.points().filter((mapPoint) => mapPoint.tag === undefined).length).toBe(
      2,
    );

    button('Rectángulo en el mapa').click();
    await settle();
    expect(FakeGeoMap.last!.selectingArea()).toBe(true);
    FakeGeoMap.last!.areaSelected.emit({ south: 4.9, west: -74, north: 5, east: -73.5 });
    await settle();
    expect(FakeGeoMap.last!.selectingArea()).toBe(false);

    button('Agregar 1 puntos').click();
    const request = context.http.expectOne({ method: 'POST', url: `${URL}/stops` });
    expect(request.request.body).toEqual({ propertyIds: ['n'] });
    request.flush(stops([ANA, BETO, CARLA, near]));
    await settle();
    expect(listed()).toEqual(['Ana', 'Beto', 'Carla', 'Nora']);
  });

  it('fija el inicio del recorrido en el mapa y cambia el nombre', async () => {
    await open();

    button('Nombre e inicio').click();
    await settle();
    expect(FakeGeoMap.last!.placing()).toBe(true);
    FakeGeoMap.last!.placed.emit({ latitude: 4.9281234567, longitude: -73.8312346 });
    await settle();
    type(element, 'input[maxlength="80"]', 'R01 Centro histórico');
    button('Guardar').click();
    const request = context.http.expectOne({ method: 'PUT', url: URL });
    expect(request.request.body).toEqual({
      name: 'R01 Centro histórico',
      startLatitude: 4.928123,
      startLongitude: -73.831235,
    });
    request.flush({ ...ROUTE, name: 'R01 Centro histórico' });
    await settle();
    expect(textOf(element.querySelector('h1')!)).toBe('R01 Centro histórico');
  });

  it('eliminar la ruta pide confirmación y vuelve a la lista', async () => {
    await open();

    button('Eliminar').click();
    context.http.expectOne({ method: 'DELETE', url: URL }).flush(null);
    await settle();
    expect(context.router.navigate).toHaveBeenCalledWith(['/rutas']);
  });

  it('quien solo consulta ve la ruta y la exporta, pero no la cambia', async () => {
    await open('VIEWER');

    expect(textOf(element)).toContain('Exportar libro de ruta');
    expect(textOf(element)).not.toContain('Sugerir orden');
    expect(textOf(element)).not.toContain('Nombre e inicio');
    expect(element.querySelector('.handle')).toBeNull();
  });

  it('reordena y guarda una ruta de 500 puntos sin bloquear la pantalla', async () => {
    const many = Array.from({ length: 500 }, (_, index) =>
      point(`p${index}`, index + 1, `Suscriptor ${index + 1}`, 4.9 + index / 10000),
    );
    await open('OPERATOR', many);

    const started = performance.now();
    actions().drop({ previousIndex: 499, currentIndex: 0 });
    await settle();
    expect(performance.now() - started).toBeLessThan(1000);
    expect(listed()[0]).toBe('Suscriptor 500');
    expect(textOf(element.querySelector('.stops .sequence')!)).toBe('1');

    button('Guardar orden').click();
    const request = context.http.expectOne({ method: 'PUT', url: `${URL}/sequence` });
    expect((request.request.body as { propertyIds: string[] }).propertyIds.length).toBe(500);
    request.flush(stops([many[499], ...many.slice(0, 499)]));
    await settle();
  });
});

describe('routeBookCsv', () => {
  it('se puede volver a cargar: ruta, secuencia y NUIU, con el resto como referencia', () => {
    const csv = routeBookCsv('R01 Centro', [
      ANA,
      { ...CARLA, address: 'Vereda "El Roble"; finca' },
    ]);
    const lines = csv.replace('\uFEFF', '').trim().split('\r\n');

    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(lines[0]).toBe(
      'Ruta;Secuencia;NUIU;Código suscriptor;Nombre;Dirección;Sector;Medidor (ref.);Código anterior (ref.);Latitud;Longitud',
    );
    expect(lines[1]).toBe('R01 Centro;1;5001;1;Ana;Calle 1;;MED-1;GUA-1;4.932;-73.83');
    expect(lines[2]).toBe('R01 Centro;2;5003;3;Carla;"Vereda ""El Roble""; finca";;MED-3;GUA-3;;');
  });
});
