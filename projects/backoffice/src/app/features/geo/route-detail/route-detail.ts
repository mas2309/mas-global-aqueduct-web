import {
  CdkDrag,
  CdkDragDrop,
  CdkDragHandle,
  CdkDropList,
  moveItemInArray,
} from '@angular/cdk/drag-drop';
import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { filter } from 'rxjs';
import { SessionStore } from '../../../core/auth/session-store';
import { Notifier } from '../../../core/ui/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { saveFile } from '../../../shared/ui/save-file';
import { GeoMap, isInArea, MapArea, MapPoint } from '../geo-map/geo-map';
import {
  distanceLabel,
  isInColombia,
  LatLon,
  metersBetween,
  parseCoordinate,
  roundCoordinate,
} from '../geo-utils';
import { ServicePoint } from '../geo.models';
import {
  MAX_ROUTE_NAME,
  READING_ROUTES_URL,
  ReadingRoute,
  RouteRequest,
  RouteStop,
  RouteSuggestion,
} from '../reading-routes/reading-routes.models';
import { matchesQuery, normalizeText } from '../service-point-search';
import { routeBookCsv } from './route-book';

/** Colores del mapa de la ruta; la leyenda usa los mismos. */
export const ROUTE_COLORS = {
  stop: '#1565c0',
  start: '#212121',
  candidate: '#9e9e9e',
  chosen: '#ef6c00',
} as const;

/** Lo que hace la pantalla: ordenar la ruta, agregarle puntos o fijar su inicio. */
type Mode = 'order' | 'add' | 'start';

/** Puntos sin ruta que se listan para elegir; el buscador y el rectángulo en el mapa llegan al resto. */
const MAX_CANDIDATES = 200;

/**
 * Una ruta de lectura (KAN-37): sus puntos en orden de visita, en una lista que se reordena arrastrando y en el
 * mapa, numerados y unidos por la línea del recorrido. El orden sugerido por cercanía se ve antes de guardarlo y se
 * puede ajustar; también se agregan puntos sin ruta (de la lista o con un rectángulo en el mapa), se fija dónde
 * empieza el recorrido y se exporta el libro de ruta.
 */
@Component({
  selector: 'aq-route-detail',
  imports: [
    CdkDrag,
    CdkDragHandle,
    CdkDropList,
    GeoMap,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    RouterLink,
  ],
  templateUrl: './route-detail.html',
  styleUrl: './route-detail.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RouteDetail {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);
  private readonly dialog = inject(MatDialog);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);

  /** De la URL (/rutas/:id). */
  readonly id = input.required<string>();

  protected readonly route = httpResource<ReadingRoute>(() => `${READING_ROUTES_URL}/${this.id()}`);
  protected readonly stops = httpResource<RouteStop[]>(
    () => `${READING_ROUTES_URL}/${this.id()}/stops`,
  );
  protected readonly unrouted = httpResource<ServicePoint[]>(() =>
    this.mode() === 'add' ? `${READING_ROUTES_URL}/unrouted` : undefined,
  );

  protected readonly colors = ROUTE_COLORS;
  protected readonly maxName = MAX_ROUTE_NAME;
  protected readonly maxCandidates = MAX_CANDIDATES;

  protected readonly mode = signal<Mode>('order');
  protected readonly selectedId = signal<string | null>(null);
  /** El orden que se está ajustando; null mientras sea el guardado. */
  protected readonly edited = signal<ServicePoint[] | null>(null);
  protected readonly suggestion = signal<RouteSuggestion | null>(null);
  protected readonly busy = signal(false);
  protected readonly position = signal('');

  protected readonly query = signal('');
  protected readonly chosen = signal<ReadonlySet<string>>(new Set());
  protected readonly selectingArea = signal(false);

  protected readonly newName = signal('');
  protected readonly draft = signal<LatLon | null>(null);
  protected readonly typedLatitude = signal('');
  protected readonly typedLongitude = signal('');

  private readonly saved = computed(() =>
    this.stops.hasValue() ? this.stops.value().map((stop) => stop.point) : [],
  );
  protected readonly points = computed(() => this.edited() ?? this.saved());
  protected readonly dirty = computed(() => this.edited() !== null);
  protected readonly located = computed(
    () => this.points().filter((point) => point.location).length,
  );

  protected readonly start = computed<LatLon | null>(() => {
    const route = this.route.hasValue() ? this.route.value() : null;
    return route && route.startLatitude !== null && route.startLongitude !== null
      ? { latitude: route.startLatitude, longitude: route.startLongitude }
      : null;
  });

  /** El recorrido en línea recta con el orden de la lista: cambia mientras se arrastra. */
  protected readonly path = computed<LatLon[]>(() => {
    const stops = this.points().flatMap((point) => (point.location ? [point.location] : []));
    const start = this.start();
    return start ? [start, ...stops] : stops;
  });
  protected readonly length = computed(() => distanceLabel(pathMeters(this.path())));

  protected readonly selected = computed(() => {
    const id = this.selectedId();
    const index = this.points().findIndex((point) => point.propertyId === id);
    return index < 0 ? null : { point: this.points()[index], sequence: index + 1 };
  });

  protected readonly candidates = computed(() => {
    const all = this.unrouted.hasValue() ? this.unrouted.value() : [];
    return all.filter((point) => matchesQuery(point, this.query()));
  });
  protected readonly listedCandidates = computed(() => this.candidates().slice(0, MAX_CANDIDATES));

  protected readonly mapPoints = computed<MapPoint[]>(() => {
    const stops = this.points().flatMap((point, index) =>
      point.location
        ? [
            {
              id: point.propertyId,
              latitude: point.location.latitude,
              longitude: point.location.longitude,
              color: ROUTE_COLORS.stop,
              label: `${index + 1}. ${point.subscriberCode} · ${point.subscriberName}`,
              tag: String(index + 1),
            },
          ]
        : [],
    );
    const start = this.mode() === 'start' ? null : this.start();
    const startPoint: MapPoint[] = start
      ? [
          {
            id: 'start',
            ...start,
            color: ROUTE_COLORS.start,
            label: 'Inicio del recorrido',
            tag: 'I',
          },
        ]
      : [];
    if (this.mode() !== 'add') {
      return [...startPoint, ...stops];
    }
    const chosen = this.chosen();
    const candidates = (this.unrouted.hasValue() ? this.unrouted.value() : []).flatMap((point) =>
      point.location
        ? [
            {
              id: point.propertyId,
              latitude: point.location.latitude,
              longitude: point.location.longitude,
              color: chosen.has(point.propertyId) ? ROUTE_COLORS.chosen : ROUTE_COLORS.candidate,
              label: `Sin ruta: ${point.subscriberCode} · ${point.subscriberName}`,
            },
          ]
        : [],
    );
    return [...startPoint, ...stops, ...candidates];
  });

  // --- Orden ---

  protected drop(event: CdkDragDrop<ServicePoint[]>): void {
    if (event.previousIndex === event.currentIndex) {
      return;
    }
    const order = [...this.points()];
    moveItemInArray(order, event.previousIndex, event.currentIndex);
    this.edited.set(order);
  }

  /** Para rutas largas, donde arrastrar de un extremo a otro es incómodo. */
  protected moveSelected(): void {
    const selected = this.selected();
    const target = Number(this.position());
    const total = this.points().length;
    if (!selected || !Number.isInteger(target) || target < 1 || target > total) {
      this.notifier.error(`Escribe una posición entre 1 y ${total}.`);
      return;
    }
    const order = [...this.points()];
    moveItemInArray(order, selected.sequence - 1, target - 1);
    this.edited.set(order);
    this.position.set('');
  }

  protected suggest(): void {
    this.busy.set(true);
    this.http
      .post<RouteSuggestion>(`${READING_ROUTES_URL}/${this.id()}/suggest-sequence`, null)
      .subscribe({
        next: (suggestion) => {
          this.busy.set(false);
          const byId = new Map(this.points().map((point) => [point.propertyId, point]));
          const order = suggestion.order.flatMap((id) => byId.get(id) ?? []);
          if (order.length !== this.points().length) {
            // La ruta cambió en otra sesión: se recarga en vez de mezclar
            this.notifier.error(
              'La ruta cambió mientras la veías. Vuelve a pedir el orden sugerido.',
            );
            this.discardOrder();
            this.stops.reload();
            return;
          }
          this.suggestion.set(suggestion);
          this.edited.set(order);
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.apiError(error);
        },
      });
  }

  protected saveOrder(): void {
    const order = this.edited();
    if (!order || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.http
      .put<RouteStop[]>(`${READING_ROUTES_URL}/${this.id()}/sequence`, {
        propertyIds: order.map((point) => point.propertyId),
      })
      .subscribe({
        next: (stops) => {
          this.busy.set(false);
          this.stops.set(stops);
          this.discardOrder();
          this.notifier.success('Orden de visita guardado');
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.apiError(error, {
            400: 'La ruta cambió mientras la ordenabas. Recarga la página y vuelve a ordenarla.',
            403: 'Tu usuario no puede cambiar las rutas o el módulo de mapas está apagado.',
          });
        },
      });
  }

  protected discardOrder(): void {
    this.edited.set(null);
    this.suggestion.set(null);
  }

  protected removeSelected(): void {
    const selected = this.selected();
    if (!selected || this.busy()) {
      return;
    }
    const id = selected.point.propertyId;
    this.busy.set(true);
    this.http.post<void>(`${READING_ROUTES_URL}/unassign`, { propertyIds: [id] }).subscribe({
      next: () => {
        this.busy.set(false);
        this.stops.update((stops) =>
          renumber((stops ?? []).filter((stop) => stop.point.propertyId !== id)),
        );
        this.edited.update((order) => order && order.filter((point) => point.propertyId !== id));
        this.suggestion.set(null);
        this.selectedId.set(null);
        this.notifier.success('El punto quedó sin ruta');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.notifier.apiError(error);
      },
    });
  }

  // --- Agregar puntos ---

  protected startAdding(): void {
    this.discardOrder();
    this.chosen.set(new Set());
    this.query.set('');
    this.mode.set('add');
  }

  protected toggle(propertyId: string): void {
    this.chosen.update((chosen) => {
      const next = new Set(chosen);
      if (!next.delete(propertyId)) {
        next.add(propertyId);
      }
      return next;
    });
  }

  protected chooseListed(): void {
    this.chosen.update((chosen) => {
      const next = new Set(chosen);
      this.listedCandidates().forEach((point) => next.add(point.propertyId));
      return next;
    });
  }

  protected onArea(area: MapArea): void {
    const inside = this.candidates().filter(
      (point) => point.location && isInArea(point.location, area),
    );
    this.chosen.update(
      (chosen) => new Set([...chosen, ...inside.map((point) => point.propertyId)]),
    );
    this.selectingArea.set(false);
    if (inside.length === 0) {
      this.notifier.error('No hay puntos sin ruta dentro del rectángulo.');
    }
  }

  protected onPointSelected(id: string): void {
    if (this.mode() === 'add' && !this.points().some((point) => point.propertyId === id)) {
      this.toggle(id);
      return;
    }
    if (id !== 'start') {
      this.selectedId.set(id);
    }
  }

  protected addChosen(): void {
    // En el orden de la lista: los elegidos en el mapa quedan donde caigan; luego se ordena la ruta
    const ids = (this.unrouted.hasValue() ? this.unrouted.value() : [])
      .map((point) => point.propertyId)
      .filter((id) => this.chosen().has(id));
    if (ids.length === 0 || this.busy()) {
      return;
    }
    this.busy.set(true);
    this.http
      .post<RouteStop[]>(`${READING_ROUTES_URL}/${this.id()}/stops`, { propertyIds: ids })
      .subscribe({
        next: (stops) => {
          this.busy.set(false);
          this.stops.set(stops);
          this.closeMode();
          this.notifier.success(
            `${ids.length} puntos agregados al final. Usa «Sugerir orden» para ubicarlos en el recorrido.`,
          );
        },
        error: (error: unknown) => {
          this.busy.set(false);
          this.notifier.apiError(error, {
            403: 'Tu usuario no puede cambiar las rutas o el módulo de mapas está apagado.',
            404: 'Algunos puntos ya no están activos. Vuelve a abrir «Agregar puntos».',
          });
        },
      });
  }

  // --- Datos de la ruta e inicio ---

  protected startEditing(): void {
    const route = this.route.hasValue() ? this.route.value() : null;
    this.discardOrder();
    this.newName.set(route?.name ?? '');
    this.setDraft(this.start());
    this.mode.set('start');
  }

  protected onPlaced(position: LatLon): void {
    if (this.mode() === 'start') {
      this.setDraft(position);
    }
  }

  protected showTyped(): void {
    const latitude = parseCoordinate(this.typedLatitude());
    const longitude = parseCoordinate(this.typedLongitude());
    if (latitude === null || longitude === null || !isInColombia({ latitude, longitude })) {
      this.notifier.error(
        'Escribe la latitud y la longitud en grados decimales, por ejemplo 4.9295 y -73.8323.',
      );
      return;
    }
    this.setDraft({ latitude, longitude });
  }

  protected clearStart(): void {
    this.setDraft(null);
  }

  protected saveDetails(): void {
    const name = this.newName().trim();
    const start = this.draft();
    if (!name || this.busy()) {
      return;
    }
    if (start && !isInColombia(start)) {
      this.notifier.error('El inicio queda fuera de Colombia.');
      return;
    }
    const request: RouteRequest = {
      name,
      startLatitude: start?.latitude ?? null,
      startLongitude: start?.longitude ?? null,
    };
    this.busy.set(true);
    this.http.put<ReadingRoute>(`${READING_ROUTES_URL}/${this.id()}`, request).subscribe({
      next: (route) => {
        this.busy.set(false);
        this.route.set(route);
        this.closeMode();
        this.notifier.success('Ruta actualizada');
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.notifier.apiError(error, {
          403: 'Tu usuario no puede cambiar las rutas o el módulo de mapas está apagado.',
          409: `Ya hay una ruta llamada ${name}.`,
        });
      },
    });
  }

  protected closeMode(): void {
    this.mode.set('order');
    this.selectingArea.set(false);
    this.chosen.set(new Set());
    this.setDraft(null);
  }

  protected remove(): void {
    const route = this.route.hasValue() ? this.route.value() : null;
    if (!route) {
      return;
    }
    const data: ConfirmDialogData = {
      title: `¿Eliminar la ruta ${route.name}?`,
      message: `Sus ${this.points().length} puntos quedan sin ruta. Las lecturas no se borran.`,
      confirmLabel: 'Eliminar',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data, width: '440px' })
      .afterClosed()
      .pipe(filter((confirmed) => confirmed === true))
      .subscribe(() =>
        this.http.delete<void>(`${READING_ROUTES_URL}/${route.id}`).subscribe({
          next: () => {
            this.notifier.success(`Ruta ${route.name} eliminada`);
            void this.router.navigate(['/rutas']);
          },
          error: (error: unknown) => this.notifier.apiError(error),
        }),
      );
  }

  protected exportBook(): void {
    const route = this.route.hasValue() ? this.route.value() : null;
    if (!route) {
      return;
    }
    const csv = routeBookCsv(route.name, this.points());
    saveFile(
      new Blob([csv], { type: 'text/csv;charset=utf-8' }),
      `libro-de-ruta-${slug(route.name)}.csv`,
    );
  }

  protected distance(meters: number): string {
    return distanceLabel(meters);
  }

  private setDraft(position: LatLon | null): void {
    const rounded = position && {
      latitude: roundCoordinate(position.latitude),
      longitude: roundCoordinate(position.longitude),
    };
    this.draft.set(rounded);
    this.typedLatitude.set(rounded ? String(rounded.latitude) : '');
    this.typedLongitude.set(rounded ? String(rounded.longitude) : '');
  }
}

function pathMeters(path: LatLon[]): number {
  let total = 0;
  for (let index = 1; index < path.length; index++) {
    total += metersBetween(path[index - 1], path[index]);
  }
  return total;
}

function renumber(stops: RouteStop[]): RouteStop[] {
  return stops.map((stop, index) => ({ ...stop, sequence: index + 1 }));
}

function slug(text: string): string {
  return (
    normalizeText(text)
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '') || 'ruta'
  );
}
