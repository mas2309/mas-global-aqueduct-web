import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import { SessionStore } from '../../../core/auth/session-store';
import { Notifier } from '../../../core/ui/notifier';
import { GeoMap, MapPoint } from '../geo-map/geo-map';
import {
  distanceLabel,
  isInColombia,
  LatLon,
  metersBetween,
  parseCoordinate,
  roundCoordinate,
} from '../geo-utils';
import {
  GEO_SETTINGS_URL,
  GeoSettings,
  LOCATION_SOURCE_LABELS,
  LocationChange,
  ManualLocationRequest,
  SERVICE_POINTS_URL,
  ServicePoint,
} from '../geo.models';

/** Colores de los puntos por cómo se ubicaron; la leyenda de la pantalla usa los mismos. */
export const POINT_COLORS = {
  gps: '#2e7d32',
  lowAccuracy: '#ef6c00',
  manual: '#1565c0',
  imported: '#6a1b9a',
} as const;

/** Con miles de predios la lista se recorta: el buscador encuentra el resto. */
const MAX_LISTED = 200;

/**
 * Mapa de los puntos de servicio del prestador (KAN-35): ver dónde está cada predio, cuáles faltan por ubicar y
 * corregir la ubicación desde la oficina, moviendo la marca o escribiendo las coordenadas.
 */
@Component({
  selector: 'aq-service-points-map',
  imports: [
    DatePipe,
    DecimalPipe,
    GeoMap,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSlideToggleModule,
    RouterLink,
  ],
  templateUrl: './service-points-map.html',
  styleUrl: './service-points-map.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ServicePointsMap {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);
  protected readonly session = inject(SessionStore);

  protected readonly points = httpResource<ServicePoint[]>(() => SERVICE_POINTS_URL);
  private readonly settings = httpResource<GeoSettings>(() => GEO_SETTINGS_URL);

  protected readonly sourceLabels = LOCATION_SOURCE_LABELS;
  protected readonly colors = POINT_COLORS;
  protected readonly maxListed = MAX_LISTED;

  protected readonly query = signal('');
  protected readonly onlyMissing = signal(false);
  protected readonly selectedId = signal<string | null>(null);
  protected readonly placing = signal(false);
  protected readonly draft = signal<LatLon | null>(null);
  protected readonly typedLatitude = signal('');
  protected readonly typedLongitude = signal('');
  protected readonly saving = signal(false);
  protected readonly history = signal<LocationChange[] | null>(null);
  protected readonly photoUrl = signal<string | null>(null);

  protected readonly minAccuracy = computed(() =>
    this.settings.hasValue() ? this.settings.value().minAccuracyMeters : 10,
  );
  private readonly all = computed(() => (this.points.hasValue() ? this.points.value() : []));
  protected readonly total = computed(() => this.all().length);
  protected readonly located = computed(() => this.all().filter((point) => point.location).length);

  protected readonly filtered = computed(() => {
    const words = normalize(this.query()).split(/\s+/).filter(Boolean);
    return this.all().filter(
      (point) =>
        (!this.onlyMissing() || !point.location) &&
        words.every((word) => searchableText(point).includes(word)),
    );
  });
  protected readonly listed = computed(() => this.filtered().slice(0, MAX_LISTED));

  protected readonly mapPoints = computed<MapPoint[]>(() =>
    this.all().flatMap((point) =>
      point.location
        ? [
            {
              id: point.propertyId,
              latitude: point.location.latitude,
              longitude: point.location.longitude,
              color: this.colorOf(point),
              label: `${point.subscriberCode} · ${point.subscriberName}`,
            },
          ]
        : [],
    ),
  );

  protected readonly selected = computed(
    () => this.all().find((point) => point.propertyId === this.selectedId()) ?? null,
  );

  /** Cuánto se mueve el punto con la ubicación propuesta; null si no tenía ubicación. */
  protected readonly moved = computed(() => {
    const location = this.selected()?.location;
    const draft = this.draft();
    return location && draft ? distanceLabel(metersBetween(location, draft)) : null;
  });

  /** La foto se pide con la sesión (no es un enlace público); la marca de tiempo evita ver una anterior. */
  private readonly photo = httpResource.blob(() => {
    const point = this.selected();
    return point?.location?.hasPhoto
      ? `${SERVICE_POINTS_URL}/${point.propertyId}/photo?v=${encodeURIComponent(point.location.capturedAt)}`
      : undefined;
  });

  constructor() {
    effect((onCleanup) => {
      const blob = this.photo.hasValue() ? this.photo.value() : null;
      if (!blob || typeof URL.createObjectURL !== 'function') {
        this.photoUrl.set(null);
        return;
      }
      const url = URL.createObjectURL(blob);
      this.photoUrl.set(url);
      onCleanup(() => URL.revokeObjectURL(url));
    });
  }

  protected isLowAccuracy(point: ServicePoint): boolean {
    const location = point.location;
    return (
      location?.source === 'FIELD_GPS' &&
      location.accuracyMeters !== null &&
      location.accuracyMeters > this.minAccuracy()
    );
  }

  protected colorOf(point: ServicePoint): string {
    switch (point.location?.source) {
      case 'FIELD_GPS':
        return this.isLowAccuracy(point) ? POINT_COLORS.lowAccuracy : POINT_COLORS.gps;
      case 'IMPORT':
        return POINT_COLORS.imported;
      default:
        return POINT_COLORS.manual;
    }
  }

  protected select(propertyId: string): void {
    if (this.selectedId() === propertyId) {
      return;
    }
    this.cancelEdit();
    this.history.set(null);
    this.selectedId.set(propertyId);
  }

  protected startPlacing(): void {
    const location = this.selected()?.location;
    this.placing.set(true);
    this.setDraft(location ? { latitude: location.latitude, longitude: location.longitude } : null);
  }

  /** Clic en el mapa o marca arrastrada. */
  protected onPlaced(position: LatLon): void {
    if (this.placing()) {
      this.setDraft(position);
    }
  }

  protected showTyped(): void {
    const latitude = parseCoordinate(this.typedLatitude());
    const longitude = parseCoordinate(this.typedLongitude());
    if (
      latitude === null ||
      longitude === null ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      this.notifier.error(
        'Escribe la latitud y la longitud en grados decimales, por ejemplo 4.9295 y -73.8323.',
      );
      return;
    }
    this.setDraft({ latitude, longitude });
  }

  protected cancelEdit(): void {
    this.placing.set(false);
    this.setDraft(null);
  }

  protected save(): void {
    const point = this.selected();
    const draft = this.draft();
    if (!point || !draft || this.saving()) {
      return;
    }
    if (!isInColombia(draft)) {
      this.notifier.error(
        'El punto queda fuera de Colombia: revisa que la latitud y la longitud no estén invertidas.',
      );
      return;
    }
    const request: ManualLocationRequest = { ...draft, source: 'MANUAL' };
    this.saving.set(true);
    this.http
      .put<ServicePoint>(`${SERVICE_POINTS_URL}/${point.propertyId}/location`, request)
      .subscribe({
        next: (saved) => {
          this.saving.set(false);
          this.points.update((list) =>
            list?.map((item) => (item.propertyId === saved.propertyId ? saved : item)),
          );
          this.cancelEdit();
          this.history.set(null);
          this.notifier.success('Ubicación guardada');
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.notifier.apiError(error, {
            403: 'Tu usuario no puede cambiar ubicaciones o el módulo de mapas está apagado.',
            422: 'El punto queda fuera de Colombia: revisa que la latitud y la longitud no estén invertidas.',
          });
        },
      });
  }

  protected loadHistory(): void {
    const point = this.selected();
    if (!point) {
      return;
    }
    this.http
      .get<LocationChange[]>(`${SERVICE_POINTS_URL}/${point.propertyId}/location/history`)
      .subscribe({
        next: (changes) => this.history.set(changes),
        error: (error: unknown) => this.notifier.apiError(error),
      });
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

function normalize(text: string): string {
  return text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function searchableText(point: ServicePoint): string {
  return normalize(
    [
      point.subscriberCode,
      point.subscriberName,
      point.address,
      point.sector,
      point.meterSerial,
      point.legacyCode,
      point.propertyCode,
    ]
      .filter((value) => value !== null && value !== undefined)
      .join(' '),
  );
}
