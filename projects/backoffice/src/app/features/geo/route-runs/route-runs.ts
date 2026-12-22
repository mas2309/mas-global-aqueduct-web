import { DatePipe } from '@angular/common';
import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { forkJoin, of } from 'rxjs';
import { SessionStore } from '../../../core/auth/session-store';
import { Notifier } from '../../../core/ui/notifier';
import { Member } from '../../members/member.models';
import { membersUrl } from '../../members/members-api';
import { BillingPeriod, periodLabel } from '../../readings/reading.models';
import { PERIODS_URL } from '../../readings/readings-api';
import { GeoMap, MapPoint, TRACK_COLOR } from '../geo-map/geo-map';
import { distanceLabel, LatLon } from '../geo-utils';
import { ManualLocationRequest, SERVICE_POINTS_URL, ServicePoint } from '../geo.models';
import {
  READING_ROUTES_URL,
  ReadingRoute,
  RouteStop,
  RouteSuggestion,
} from '../reading-routes/reading-routes.models';
import {
  durationLabel,
  LocationCorrection,
  locationCorrections,
  ROUTE_RUNS_URL,
  RunDetail,
  RunSummary,
  SuggestionBasis,
} from './route-runs.models';

/** Colores del mapa de un recorrido; la leyenda usa los mismos. */
export const RUN_COLORS = {
  planned: '#1565c0',
  notVisited: '#9e9e9e',
  reading: '#2e7d32',
  outOfOrder: '#ef6c00',
  far: '#c62828',
  start: '#212121',
  track: TRACK_COLOR,
} as const;

/** Para sugerir correcciones de ubicación se miran los últimos recorridos con lecturas. */
const RUNS_FOR_CORRECTIONS = 3;

/**
 * Recorridos reales de una ruta (KAN-41): por dónde pasó el operario (registrado por la app) sobre el orden planeado,
 * con las lecturas fuera de orden o tomadas lejos de su punto, y los indicadores para comparar. Desde aquí se usa el
 * orden real como nueva secuencia (o mezclado con el más corto) y se corrigen los puntos donde las lecturas se toman,
 * una y otra vez, en otro lugar.
 */
@Component({
  selector: 'aq-route-runs',
  imports: [
    DatePipe,
    GeoMap,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatProgressBarModule,
    MatSelectModule,
    RouterLink,
  ],
  templateUrl: './route-runs.html',
  styleUrl: './route-runs.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RouteRuns {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);
  protected readonly session = inject(SessionStore);

  /** De la URL (/rutas/:id/recorridos). */
  readonly id = input.required<string>();

  protected readonly route = httpResource<ReadingRoute>(() => `${READING_ROUTES_URL}/${this.id()}`);
  protected readonly stops = httpResource<RouteStop[]>(
    () => `${READING_ROUTES_URL}/${this.id()}/stops`,
  );
  protected readonly runs = httpResource<RunSummary[]>(() => ({
    url: ROUTE_RUNS_URL,
    params: { routeId: this.id() },
  }));
  private readonly periods = httpResource<BillingPeriod[]>(() => PERIODS_URL);
  /** Los nombres de los operarios: solo el administrador ve los recorridos de otros. */
  private readonly members = httpResource<Member[]>(() => {
    const organizationId = this.session.organization()?.organizationId;
    return organizationId && this.session.canAdministerOrganization()
      ? membersUrl(organizationId)
      : undefined;
  });

  protected readonly colors = RUN_COLORS;
  protected readonly periodId = signal('');
  private readonly chosenRunId = signal<string | null>(null);
  protected readonly preview = signal<RouteSuggestion | null>(null);
  protected readonly busy = signal(false);
  /** Correcciones ya aplicadas en esta visita: dejan de sugerirse. */
  private readonly corrected = signal<ReadonlySet<string>>(new Set());

  protected readonly periodOptions = computed(() => {
    const used = new Set(this.allRuns().map((run) => run.periodId));
    const periods = this.periods.hasValue() ? this.periods.value() : [];
    return periods
      .filter((period) => used.has(period.id))
      .map((period) => ({ id: period.id, label: periodLabel(period) }));
  });

  private readonly allRuns = computed(() => (this.runs.hasValue() ? this.runs.value() : []));
  protected readonly filteredRuns = computed(() => {
    const periodId = this.periodId();
    return periodId ? this.allRuns().filter((run) => run.periodId === periodId) : this.allRuns();
  });

  protected readonly selectedRunId = computed(() => {
    const chosen = this.chosenRunId();
    const runs = this.filteredRuns();
    return runs.some((run) => run.id === chosen) ? chosen : (runs[0]?.id ?? null);
  });

  protected readonly detail = httpResource<RunDetail>(() => {
    const id = this.selectedRunId();
    return id ? `${ROUTE_RUNS_URL}/${id}` : undefined;
  });

  /** Los últimos recorridos con lecturas, para ver qué predios se leen siempre en otro lugar. */
  private readonly recent = rxResource({
    params: () =>
      this.allRuns()
        .filter((run) => run.readings > 0)
        .slice(0, RUNS_FOR_CORRECTIONS)
        .map((run) => run.id),
    stream: ({ params }) =>
      params.length === 0
        ? of([] as RunDetail[])
        : forkJoin(params.map((id) => this.http.get<RunDetail>(`${ROUTE_RUNS_URL}/${id}`))),
  });

  private readonly pointsById = computed(
    () =>
      new Map<string, ServicePoint>(
        (this.stops.hasValue() ? this.stops.value() : []).map((stop) => [
          stop.point.propertyId,
          stop.point,
        ]),
      ),
  );

  protected readonly corrections = computed(() => {
    const details = this.recent.hasValue() ? this.recent.value() : [];
    const done = this.corrected();
    return locationCorrections(details)
      .filter((correction) => !done.has(correction.propertyId))
      .flatMap((correction) => {
        const point = this.pointsById().get(correction.propertyId);
        return point ? [{ ...correction, point }] : [];
      });
  });

  protected readonly start = computed<LatLon | null>(() => {
    const detail = this.detail.hasValue() ? this.detail.value() : null;
    return detail && detail.startLatitude !== null && detail.startLongitude !== null
      ? { latitude: detail.startLatitude, longitude: detail.startLongitude }
      : null;
  });

  /** El orden planeado en línea recta, o el propuesto mientras se previsualiza. */
  protected readonly plannedPath = computed<LatLon[]>(() => {
    const detail = this.detail.hasValue() ? this.detail.value() : null;
    if (!detail) {
      return [];
    }
    const located = new Map(
      detail.planned.flatMap((stop) =>
        stop.latitude !== null && stop.longitude !== null
          ? [[stop.propertyId, { latitude: stop.latitude, longitude: stop.longitude }] as const]
          : [],
      ),
    );
    const order = this.preview()?.order ?? detail.planned.map((stop) => stop.propertyId);
    const stops = order.flatMap((id) => located.get(id) ?? []);
    const start = this.start();
    return start ? [start, ...stops] : stops;
  });

  protected readonly track = computed<LatLon[]>(() =>
    this.detail.hasValue() ? this.detail.value().track : [],
  );

  protected readonly mapPoints = computed<MapPoint[]>(() => {
    const detail = this.detail.hasValue() ? this.detail.value() : null;
    if (!detail) {
      return [];
    }
    const notVisited = new Set(detail.notVisited);
    const planned = detail.planned.flatMap((stop) =>
      stop.latitude !== null && stop.longitude !== null
        ? [
            {
              id: `planned-${stop.propertyId}`,
              latitude: stop.latitude,
              longitude: stop.longitude,
              color: notVisited.has(stop.propertyId) ? RUN_COLORS.notVisited : RUN_COLORS.planned,
              label: `${stop.sequence}. ${this.nameOf(stop.propertyId)}${
                notVisited.has(stop.propertyId) ? ' · sin lectura' : ''
              }`,
              tag: String(stop.sequence),
            },
          ]
        : [],
    );
    const readings = detail.visits.map((visit) => ({
      id: `reading-${visit.propertyId}`,
      latitude: visit.latitude,
      longitude: visit.longitude,
      color: visit.far
        ? RUN_COLORS.far
        : visit.outOfOrder
          ? RUN_COLORS.outOfOrder
          : RUN_COLORS.reading,
      label: `Lectura ${visit.order}: ${this.nameOf(visit.propertyId)}${this.visitNote(visit)}`,
      tag: `L${visit.order}`,
    }));
    const start = this.start();
    const startPoint: MapPoint[] = start
      ? [
          {
            id: 'start',
            ...start,
            color: RUN_COLORS.start,
            label: 'Inicio del recorrido',
            tag: 'I',
          },
        ]
      : [];
    return [...startPoint, ...planned, ...readings];
  });

  protected selectRun(id: string): void {
    this.chosenRunId.set(id);
    this.preview.set(null);
  }

  protected selectPeriod(id: string): void {
    this.periodId.set(id);
    this.preview.set(null);
  }

  protected operatorName(run: RunSummary): string {
    if (run.operatorId === this.session.user()?.id) {
      return 'Tú';
    }
    const members = this.members.hasValue() ? this.members.value() : [];
    return members.find((member) => member.userId === run.operatorId)?.fullName ?? 'Operario';
  }

  protected nameOf(propertyId: string): string {
    const point = this.pointsById().get(propertyId);
    return point ? `${point.subscriberCode} · ${point.subscriberName}` : 'Predio fuera de la ruta';
  }

  protected visitNote(visit: RunDetail['visits'][number]): string {
    const notes = [
      visit.outOfOrder ? `fuera de orden (iba en el ${visit.plannedSequence})` : '',
      visit.far ? `a ${distanceLabel(visit.metersFromLocation ?? 0)} de su punto` : '',
      visit.plannedSequence === null ? 'ya no está en la ruta' : '',
    ].filter(Boolean);
    return notes.length ? ` · ${notes.join(' · ')}` : '';
  }

  protected distance(meters: number): string {
    return distanceLabel(meters);
  }

  protected duration(minutes: number): string {
    return durationLabel(minutes);
  }

  /** Primer clic: ver el orden propuesto en la lista y en el mapa, sin guardarlo. */
  protected suggest(basis: SuggestionBasis): void {
    this.busy.set(true);
    this.http
      .post<RouteSuggestion>(`${READING_ROUTES_URL}/${this.id()}/suggest-sequence`, null, {
        params: { basedOn: basis },
      })
      .subscribe({
        next: (suggestion) => {
          this.busy.set(false);
          this.preview.set(suggestion);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.apiError(error, {
            422: 'La ruta aún no tiene un recorrido con lecturas.',
          });
        },
      });
  }

  /** Segundo clic: guardarlo como el orden de visita de la ruta. */
  protected applyPreview(): void {
    const proposal = this.preview();
    if (!proposal || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.http
      .put<RouteStop[]>(`${READING_ROUTES_URL}/${this.id()}/sequence`, {
        propertyIds: proposal.order,
      })
      .subscribe({
        next: (stops) => {
          this.busy.set(false);
          this.stops.set(stops);
          this.preview.set(null);
          this.detail.reload();
          this.notifier.success(
            'Nuevo orden de visita guardado. La app lo usa al actualizar la ruta.',
          );
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.apiError(error, {
            400: 'La ruta cambió mientras la revisabas. Vuelve a pedir el orden.',
            403: 'Tu usuario no puede cambiar las rutas o el módulo de mapas está apagado.',
          });
        },
      });
  }

  protected applyCorrection(correction: LocationCorrection): void {
    if (this.busy()) {
      return;
    }
    const request: ManualLocationRequest = {
      latitude: Number(correction.suggested.latitude.toFixed(6)),
      longitude: Number(correction.suggested.longitude.toFixed(6)),
      source: 'MANUAL',
    };
    this.busy.set(true);
    this.http
      .put<ServicePoint>(`${SERVICE_POINTS_URL}/${correction.propertyId}/location`, request)
      .subscribe({
        next: () => {
          this.busy.set(false);
          this.corrected.update((done) => new Set([...done, correction.propertyId]));
          this.stops.reload();
          this.notifier.success('Ubicación corregida. El cambio queda en su historial.');
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.apiError(error, {
            403: 'Tu usuario no puede cambiar ubicaciones o el módulo de mapas está apagado.',
          });
        },
      });
  }
}
