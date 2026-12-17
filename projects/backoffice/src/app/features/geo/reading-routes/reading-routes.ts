import { DecimalPipe } from '@angular/common';
import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { Router, RouterLink } from '@angular/router';
import { SessionStore } from '../../../core/auth/session-store';
import { Notifier } from '../../../core/ui/notifier';
import { ServicePoint } from '../geo.models';
import {
  BOOK_KEY_LABELS,
  BookResponse,
  MAX_ROUTE_NAME,
  READING_ROUTES_URL,
  ReadingRoute,
  RouteRequest,
} from './reading-routes.models';

/** Problemas del libro de ruta que se listan en pantalla. */
export const SHOWN_BOOK_PROBLEMS = 50;

/**
 * Rutas de lectura del prestador (KAN-37): cuántos puntos tiene cada una y cuántos están ubicados, los puntos que
 * aún no tienen ruta, crear rutas y cargar el libro de ruta que ya usa el prestador.
 */
@Component({
  selector: 'aq-reading-routes',
  imports: [
    DecimalPipe,
    MatButtonModule,
    MatCardModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    RouterLink,
  ],
  templateUrl: './reading-routes.html',
  styleUrl: './reading-routes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingRoutes {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);
  private readonly router = inject(Router);
  protected readonly session = inject(SessionStore);

  protected readonly routes = httpResource<ReadingRoute[]>(() => READING_ROUTES_URL);
  protected readonly unrouted = httpResource<ServicePoint[]>(
    () => `${READING_ROUTES_URL}/unrouted`,
  );

  protected readonly maxName = MAX_ROUTE_NAME;
  protected readonly keyLabels = BOOK_KEY_LABELS;
  protected readonly shownProblems = SHOWN_BOOK_PROBLEMS;

  protected readonly newName = signal('');
  protected readonly creating = signal(false);

  protected readonly file = signal<File | null>(null);
  protected readonly review = signal<BookResponse | null>(null);
  protected readonly busy = signal(false);

  protected readonly totalStops = computed(() =>
    this.routes.hasValue() ? this.routes.value().reduce((sum, route) => sum + route.stops, 0) : 0,
  );
  protected readonly unroutedCount = computed(() =>
    this.unrouted.hasValue() ? this.unrouted.value().length : 0,
  );

  protected percentLocated(route: ReadingRoute): number {
    return route.stops === 0 ? 0 : (route.located / route.stops) * 100;
  }

  protected create(): void {
    const name = this.newName().trim();
    if (!name || this.creating()) {
      return;
    }
    const request: RouteRequest = { name, startLatitude: null, startLongitude: null };
    this.creating.set(true);
    this.http.post<ReadingRoute>(READING_ROUTES_URL, request).subscribe({
      next: (route) => {
        this.creating.set(false);
        this.newName.set('');
        this.notifier.success(`Ruta ${route.name} creada`);
        void this.router.navigate(['/rutas', route.id]);
      },
      error: (error: unknown) => {
        this.creating.set(false);
        this.notifier.apiError(error, {
          403: 'Tu usuario no puede cambiar las rutas o el módulo de mapas está apagado.',
          409: `Ya hay una ruta llamada ${name}.`,
        });
      },
    });
  }

  protected chooseFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const chosen = input.files?.[0] ?? null;
    input.value = '';
    this.file.set(chosen);
    this.review.set(null);
    if (chosen) {
      this.send(chosen, true);
    }
  }

  protected load(): void {
    const file = this.file();
    if (file) {
      this.send(file, false);
    }
  }

  protected discard(): void {
    this.file.set(null);
    this.review.set(null);
  }

  private send(file: File, validateOnly: boolean): void {
    const form = new FormData();
    form.append('file', file, file.name);
    form.append('validateOnly', String(validateOnly));
    this.busy.set(true);
    this.http.post<BookResponse>(`${READING_ROUTES_URL}/import`, form).subscribe({
      next: (response) => {
        this.busy.set(false);
        if (response.saved) {
          this.notifier.success(
            `Libro de ruta cargado: ${response.routes.length} rutas, ${response.rows} puntos`,
          );
          this.discard();
          this.routes.reload();
          this.unrouted.reload();
          return;
        }
        this.review.set(response);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        this.file.set(null);
        this.notifier.apiError(error, {
          400: 'No pudimos leer el archivo: debe ser CSV o Excel.',
          403: 'Tu usuario no puede cambiar las rutas o el módulo de mapas está apagado.',
          422: 'El archivo necesita una columna «ruta» y otra con el medidor, el código anterior, el NUIU o el código del suscriptor.',
        });
      },
    });
  }
}
