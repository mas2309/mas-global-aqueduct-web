import { DecimalPipe, LowerCasePipe } from '@angular/common';
import { HttpClient, HttpParams, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { Notifier } from '../../../core/ui/notifier';
import { saveFile } from '../../../shared/ui/save-file';
import { GeoMap, MapPoint } from '../geo-map/geo-map';
import {
  COORDINATE_KEY_LABELS,
  CoordinateImportOptions,
  CoordinateImportReview,
  CoordinateKey,
  CoordinateSystemOption,
  ImportRowStatus,
  LOCATION_IMPORTS_URL,
  ROW_STATUS_LABELS,
} from './coordinate-import.models';

/** Colores de las filas en el mapa de la revisión; la leyenda usa los mismos. */
export const ROW_COLORS: Partial<Record<ImportRowStatus, string>> = {
  READY: '#2e7d32',
  OUTLIER: '#ef6c00',
  KEEPS_EXISTING: '#1565c0',
};

/** Filas con algo que revisar que se listan en pantalla; todas van en el reporte. */
export const SHOWN_PROBLEMS = 100;

/** CTM12 (Origen Nacional) se reconoce por sus números; las zonas antiguas, no. */
const CTM12 = 9377;

const NO_OPTIONS: CoordinateImportOptions = {
  system: null,
  key: null,
  replaceExisting: false,
  includeOutliers: false,
};

/**
 * Carga de las ubicaciones que el prestador ya tiene en un archivo (KAN-36): CSV, Excel, KML, KMZ o shapefile, en
 * cualquiera de los sistemas de coordenadas de Colombia. Se revisa primero (qué pasa con cada fila, en un mapa) y
 * después se carga el mismo archivo con las mismas opciones.
 */
@Component({
  selector: 'aq-coordinate-import',
  imports: [
    DecimalPipe,
    GeoMap,
    LowerCasePipe,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    RouterLink,
  ],
  templateUrl: './coordinate-import.html',
  styleUrl: './coordinate-import.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CoordinateImport {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);

  protected readonly systems = httpResource<CoordinateSystemOption[]>(
    () => `${LOCATION_IMPORTS_URL}/systems`,
  );

  protected readonly keyLabels = COORDINATE_KEY_LABELS;
  protected readonly statusLabels = ROW_STATUS_LABELS;
  protected readonly colors = ROW_COLORS;
  protected readonly shownProblems = SHOWN_PROBLEMS;

  protected readonly file = signal<File | null>(null);
  protected readonly options = signal<CoordinateImportOptions>(NO_OPTIONS);
  protected readonly review = signal<CoordinateImportReview | null>(null);
  protected readonly busy = signal(false);
  /** Ubicaciones guardadas; null mientras no se cargue. */
  protected readonly loaded = signal<number | null>(null);

  /** Con coordenadas en metros sin zona conocida solo tienen sentido los sistemas en metros. */
  protected readonly systemChoices = computed(() => {
    const all = this.systems.hasValue() ? this.systems.value() : [];
    return this.review()?.systemRequired ? all.filter((system) => !system.geographic) : all;
  });

  /** Estados con filas, en el orden de la leyenda, con cuántas tiene cada uno. */
  protected readonly summary = computed(() => {
    const counts = this.review()?.counts ?? {};
    return (Object.keys(ROW_STATUS_LABELS) as ImportRowStatus[])
      .filter((status) => (counts[status] ?? 0) > 0)
      .map((status) => ({ status, count: counts[status] ?? 0, color: ROW_COLORS[status] ?? null }));
  });

  protected readonly toLoad = computed(() => {
    const counts = this.review()?.counts ?? {};
    return (counts.READY ?? 0) + (this.options().includeOutliers ? (counts.OUTLIER ?? 0) : 0);
  });

  protected readonly problems = computed(() =>
    (this.review()?.rows ?? []).filter((row) => row.status !== 'READY'),
  );

  protected readonly mapPoints = computed<MapPoint[]>(() =>
    (this.review()?.rows ?? []).flatMap((row) => {
      const color = ROW_COLORS[row.status];
      return row.latitude !== null && row.longitude !== null && color
        ? [
            {
              id: `${row.line}`,
              latitude: row.latitude,
              longitude: row.longitude,
              color,
              label: `Línea ${row.line} · ${row.subscriberName ?? row.key ?? ''}`,
            },
          ]
        : [];
    }),
  );

  /**
   * Una zona antigua elegida a mano que deja muchos puntos lejos del resto o fuera de Colombia: casi siempre es
   * otra zona. Entre zonas los puntos se corren cientos de kilómetros sin salir del país.
   */
  protected readonly wrongZone = computed(() => {
    const review = this.review();
    const system = review?.system;
    if (!review || !system || system.geographic || system.epsg === CTM12) {
      return false;
    }
    const counts = review.counts;
    const suspicious = (counts.OUTLIER ?? 0) + (counts.OUTSIDE_COLOMBIA ?? 0);
    return suspicious > 0 && suspicious >= (counts.READY ?? 0);
  });

  protected chooseFile(event: Event): void {
    const chosen = (event.target as HTMLInputElement).files?.[0] ?? null;
    // El mismo archivo se puede volver a elegir después de corregirlo
    (event.target as HTMLInputElement).value = '';
    this.file.set(chosen);
    this.options.set(NO_OPTIONS);
    this.review.set(null);
    this.loaded.set(null);
    if (chosen) {
      this.reviewFile();
    }
  }

  protected setSystem(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.change({ system: value === '' ? null : Number(value) });
  }

  protected setKey(event: Event): void {
    this.change({ key: (event.target as HTMLSelectElement).value as CoordinateKey });
  }

  protected setReplaceExisting(replaceExisting: boolean): void {
    this.change({ replaceExisting });
  }

  /** No cambia la revisión: solo cuántas se cargan. */
  protected setIncludeOutliers(includeOutliers: boolean): void {
    this.options.update((options) => ({ ...options, includeOutliers }));
  }

  protected load(): void {
    const file = this.file();
    if (!file) {
      return;
    }
    this.busy.set(true);
    this.http
      .post<CoordinateImportReview>(LOCATION_IMPORTS_URL, this.form(file), {
        params: this.params(),
      })
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          this.review.set(result);
          const loaded = result.loaded ?? 0;
          this.loaded.set(loaded);
          this.notifier.success(
            loaded === 1 ? 'Se cargó 1 ubicación' : `Se cargaron ${loaded} ubicaciones`,
          );
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  protected startOver(): void {
    this.file.set(null);
    this.options.set(NO_OPTIONS);
    this.review.set(null);
    this.loaded.set(null);
  }

  /** Las filas que no se cargan o hay que revisar, para corregirlas en el archivo original. */
  protected downloadReport(): void {
    const header = ['línea', 'dato_del_predio', 'suscriptor', 'estado', 'motivo'];
    const lines = this.problems().map((row) =>
      [
        `${row.line}`,
        row.key ?? '',
        row.subscriberName ?? '',
        ROW_STATUS_LABELS[row.status],
        row.message ?? '',
      ]
        .map(csvCell)
        .join(';'),
    );
    const csv = `\uFEFF${[header.map(csvCell).join(';'), ...lines].join('\r\n')}\r\n`;
    const name = this.file()?.name.replace(/\.[^.]+$/, '') ?? 'coordenadas';
    saveFile(new Blob([csv], { type: 'text/csv;charset=utf-8' }), `revision-${name}.csv`);
  }

  private change(patch: Partial<CoordinateImportOptions>): void {
    this.options.update((options) => ({ ...options, ...patch }));
    this.reviewFile();
  }

  private reviewFile(): void {
    const file = this.file();
    if (!file) {
      return;
    }
    this.busy.set(true);
    this.http
      .post<CoordinateImportReview>(`${LOCATION_IMPORTS_URL}/review`, this.form(file), {
        params: this.params(),
      })
      .subscribe({
        next: (review) => {
          this.busy.set(false);
          this.review.set(review);
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  private form(file: File): FormData {
    const form = new FormData();
    form.append('file', file, file.name);
    return form;
  }

  private params(): HttpParams {
    const options = this.options();
    let params = new HttpParams()
      .set('replaceExisting', options.replaceExisting)
      .set('includeOutliers', options.includeOutliers);
    if (options.system !== null) {
      params = params.set('system', options.system);
    }
    if (options.key !== null) {
      params = params.set('key', options.key);
    }
    return params;
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    this.notifier.apiError(error, {
      400: 'No pudimos leer el archivo: debe ser CSV, Excel, KML, KMZ o un shapefile de puntos en ZIP.',
      403: 'No tienes permiso para cargar ubicaciones o el módulo de mapas está apagado.',
      413: 'El archivo pesa más de 5 MB.',
      422:
        this.options().system !== null
          ? 'Ese sistema no corresponde al archivo: latitud y longitud van con un sistema en grados; este y norte, con uno en metros.'
          : 'El archivo debe tener una columna para encontrar el predio (medidor, código anterior, NUIU o código del suscriptor) y las coordenadas (latitud y longitud, o este y norte).',
    });
  }
}

/** Entre comillas, con las comillas internas dobladas: así abre bien en Excel. */
function csvCell(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}
