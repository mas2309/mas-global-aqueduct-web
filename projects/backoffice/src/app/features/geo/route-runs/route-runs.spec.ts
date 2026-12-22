import { Component, input, output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TestRequest } from '@angular/common/http/testing';
import { access, AQUEDUCT_ID, authResponse } from '../../../../testing/fixtures';
import { PageTestContext, settle, setUpPage, textOf } from '../../../../testing/setup';
import { OrganizationRole } from '../../../core/auth/auth.models';
import { Notifier } from '../../../core/ui/notifier';
import { GeoMap, MapArea, MapPoint } from '../geo-map/geo-map';
import { LatLon } from '../geo-utils';
import { SERVICE_POINTS_URL, ServicePoint } from '../geo.models';
import {
  READING_ROUTES_URL,
  ReadingRoute,
  RouteStop,
} from '../reading-routes/reading-routes.models';
import { RouteRuns } from './route-runs';
import { ROUTE_RUNS_URL, RunDetail, RunSummary, RunVisit } from './route-runs.models';

/** Leaflet no se dibuja en jsdom: las pruebas usan este mapa falso, con las mismas entradas y salidas. */
@Component({ selector: 'aq-geo-map', template: '' })
class FakeGeoMap {
  static last?: FakeGeoMap;
  readonly points = input<MapPoint[]>([]);
  readonly selectedId = input<string | null>(null);
  readonly placing = input(false);
  readonly draft = input<LatLon | null>(null);
  readonly path = input<LatLon[]>([]);
  readonly track = input<LatLon[]>([]);
  readonly selectingArea = input(false);
  readonly pointSelected = output<string>();
  readonly placed = output<LatLon>();
  readonly areaSelected = output<MapArea>();

  constructor() {
    FakeGeoMap.last = this;
  }
}

const ROUTE_URL = `${READING_ROUTES_URL}/r1`;
const OPERATOR = 'u-operario';

function point(id: string, code: number, name: string, latitude: number): ServicePoint {
  return {
    propertyId: id,
    subscriberId: `s-${id}`,
    subscriberCode: code,
    subscriberName: name,
    address: `Calle ${code}`,
    sector: null,
    propertyCode: 5000 + code,
    legacyCode: null,
    meterSerial: null,
    location: {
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
const ROUTE: ReadingRoute = {
  id: 'r1',
  name: 'R01 Centro',
  startLatitude: null,
  startLongitude: null,
  stops: 2,
  located: 2,
};
const STOPS: RouteStop[] = [
  { sequence: 1, point: ANA },
  { sequence: 2, point: BETO },
];

function summary(id: string, startedAt: string): RunSummary {
  return {
    id,
    routeId: 'r1',
    routeName: 'R01 Centro',
    periodId: 'p1',
    operatorId: OPERATOR,
    startedAt,
    finishedAt: startedAt.replace('13:', '15:'),
    points: 40,
    readings: 2,
  };
}

function visit(
  propertyId: string,
  order: number,
  planned: number,
  extra: Partial<RunVisit> = {},
): RunVisit {
  return {
    propertyId,
    order,
    plannedSequence: planned,
    at: '2026-12-15T13:10:00Z',
    latitude: propertyId === 'a' ? 4.932 : 4.93,
    longitude: -73.83,
    metersFromLocation: 3,
    far: false,
    outOfOrder: false,
    ...extra,
  };
}

/** Beto antes que Ana (fuera de orden) y Ana leída a 170 m de su punto, en el mismo lugar las dos veces. */
function detail(run: RunSummary, anaLatitude: number): RunDetail {
  return {
    run,
    track: [
      { latitude: 4.929, longitude: -73.83, accuracyMeters: 5, recordedAt: '2026-12-15T13:00:00Z' },
      { latitude: 4.93, longitude: -73.83, accuracyMeters: 5, recordedAt: '2026-12-15T13:10:00Z' },
    ],
    visits: [
      visit('b', 1, 2),
      visit('a', 2, 1, {
        latitude: anaLatitude,
        metersFromLocation: 170,
        far: true,
        outOfOrder: true,
      }),
    ],
    planned: [
      { propertyId: 'a', sequence: 1, latitude: 4.932, longitude: -73.83 },
      { propertyId: 'b', sequence: 2, latitude: 4.93, longitude: -73.83 },
    ],
    startLatitude: null,
    startLongitude: null,
    trackMeters: 1250,
    plannedMeters: 222,
    durationMinutes: 85,
    readingsPerHour: 1.4,
    notVisited: [],
    outOfOrder: 1,
    farReadings: 1,
    farMeters: 50,
  };
}

const LATEST = summary('run2', '2026-12-15T13:00:00Z');
const PREVIOUS = summary('run1', '2026-11-15T13:00:00Z');

describe('RouteRuns', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<RouteRuns>;
  let element: HTMLElement;
  let notifier: { success: ReturnType<typeof vi.fn>; apiError: ReturnType<typeof vi.fn> };

  afterEach(() => context.http.verify());

  /** Responde todas las peticiones pendientes a [url] (la misma puede pedirse para el detalle y la historia). */
  function flushAll(url: string, body: unknown): TestRequest[] {
    const requests = context.http.match((request) => request.url === url);
    requests.forEach((request) => request.flush(body as object));
    return requests;
  }

  async function open(role: OrganizationRole, runs: RunSummary[]): Promise<void> {
    notifier = { success: vi.fn(), apiError: vi.fn() };
    TestBed.overrideComponent(RouteRuns, {
      remove: { imports: [GeoMap] },
      add: { imports: [FakeGeoMap] },
    });
    context = setUpPage({
      session: authResponse({ organization: access({ role }) }),
      providers: [{ provide: Notifier, useValue: notifier }],
    });
    fixture = TestBed.createComponent(RouteRuns);
    fixture.componentRef.setInput('id', 'r1');
    element = fixture.nativeElement;
    await settle();
    flushAll(ROUTE_URL, ROUTE);
    flushAll(`${ROUTE_URL}/stops`, STOPS);
    flushAll('/api/v1/billing-periods', [
      { id: 'p1', year: 2026, month: 12, months: 1, status: 'OPEN', openedAt: '', closedAt: null },
    ]);
    if (role === 'ORG_ADMIN') {
      flushAll(`/api/v1/organizations/${AQUEDUCT_ID}/members`, [
        { userId: OPERATOR, fullName: 'Pedro Gómez' },
      ]);
    }
    const listed = context.http.expectOne((request) => request.url === ROUTE_RUNS_URL);
    expect(listed.request.params.get('routeId')).toBe('r1');
    listed.flush(runs);
    await settle();
    flushAll(`${ROUTE_RUNS_URL}/run2`, detail(LATEST, 4.9335));
    flushAll(`${ROUTE_RUNS_URL}/run1`, detail(PREVIOUS, 4.93352));
    await settle();
    fixture.detectChanges();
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

  it('compares the latest run with the plan, with the real path and the flagged readings', async () => {
    await open('ORG_ADMIN', [LATEST, PREVIOUS]);

    const text = textOf(element);
    expect(text).toContain('Pedro Gómez · 2 lecturas');
    expect(text).toContain('1,3 km');
    expect(text).toContain('1 h 25 min');
    expect(text).toContain('fuera de orden (iba en el 1)');
    expect(text).toContain('a 170 m de su punto');
    expect(element.querySelectorAll('.visits .flagged')).toHaveLength(1);
    expect(FakeGeoMap.last!.track()).toHaveLength(2);
    expect(FakeGeoMap.last!.path()).toHaveLength(2);
    expect(FakeGeoMap.last!.points().map((mapPoint) => mapPoint.tag)).toEqual([
      '1',
      '2',
      'L1',
      'L2',
    ]);
  });

  it('previews the real order and applies it as the route sequence in two clicks', async () => {
    await open('ORG_ADMIN', [LATEST]);

    button('Usar el orden real').click();
    const suggestion = context.http.expectOne(
      (request) => request.url === `${ROUTE_URL}/suggest-sequence`,
    );
    expect(suggestion.request.params.get('basedOn')).toBe('LAST_RUN');
    suggestion.flush({
      order: ['b', 'a'],
      metersBefore: 222,
      metersAfter: 222,
      unlocated: 0,
      basedOn: 'LAST_RUN',
      basedOnRunId: 'run2',
      basedOnRunStartedAt: LATEST.startedAt,
    });
    await settle();
    fixture.detectChanges();
    expect(textOf(element)).toContain('El orden en que se leyó en el último recorrido');

    button('Aplicar orden').click();
    const saved = context.http.expectOne(`${ROUTE_URL}/sequence`);
    expect(saved.request.method).toBe('PUT');
    expect(saved.request.body).toEqual({ propertyIds: ['b', 'a'] });
    saved.flush([
      { sequence: 1, point: BETO },
      { sequence: 2, point: ANA },
    ]);
    await settle();
    flushAll(`${ROUTE_RUNS_URL}/run2`, detail(LATEST, 4.9335));
    expect(notifier.success).toHaveBeenCalled();
  });

  it('suggests moving a point always read in the same other place', async () => {
    await open('ORG_ADMIN', [LATEST, PREVIOUS]);

    expect(textOf(element)).toContain('Ubicaciones a revisar');
    button('Mover el punto ahí').click();
    const moved = context.http.expectOne(`${SERVICE_POINTS_URL}/a/location`);
    expect(moved.request.method).toBe('PUT');
    expect(moved.request.body).toEqual({ latitude: 4.93351, longitude: -73.83, source: 'MANUAL' });
    moved.flush(ANA);
    await settle();
    flushAll(`${ROUTE_URL}/stops`, STOPS);
    await settle();
    fixture.detectChanges();
    expect(textOf(element)).not.toContain('Ubicaciones a revisar');
  });

  it('says how runs are recorded when the route has none, and a viewer cannot change the order', async () => {
    await open('VIEWER', []);

    expect(textOf(element)).toContain('Aún no hay recorridos de esta ruta.');
    expect(textOf(element)).not.toContain('Usar el orden real');
  });
});
