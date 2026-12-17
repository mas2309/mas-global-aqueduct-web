import { HttpClient, httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, effect, inject, signal } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { GeoStatus } from '../geo-status';
import {
  GEO_SETTINGS_URL,
  GeoSettings,
  GeoSettingsRequest,
  MAX_ACCURACY_METERS,
  MIN_ACCURACY_METERS,
} from '../geo.models';

/**
 * Activa o apaga la georreferenciación y las rutas de lectura del prestador, y sus opciones. Apagado, la web y la app
 * no muestran nada del módulo; lo ya guardado se conserva. Devuelve la configuración guardada.
 */
@Component({
  selector: 'aq-geo-settings-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
    MatSlideToggleModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>Mapas y rutas de lectura</h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <mat-slide-toggle formControlName="enabled" class="toggle">
          Usar georreferenciación y rutas
        </mat-slide-toggle>
        <p class="hint">
          Ubica cada predio en el mapa y organiza las rutas de lectura de los operarios. Apagado, la
          web y la app funcionan como siempre; lo ya guardado no se borra.
        </p>
        @if (form.controls.enabled.value) {
          <mat-slide-toggle formControlName="requireMeterPhoto" class="toggle">
            Exigir foto del medidor al ubicar un punto en campo
          </mat-slide-toggle>
          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Precisión mínima del GPS</mat-label>
            <input
              matInput
              type="number"
              [min]="minAccuracy"
              [max]="maxAccuracy"
              formControlName="minAccuracyMeters"
            />
            <span matTextSuffix>m</span>
            <mat-hint>Si el GPS es menos preciso, la app pide repetir la captura</mat-hint>
            @if (form.controls.minAccuracyMeters.invalid) {
              <mat-error>Debe estar entre {{ minAccuracy }} y {{ maxAccuracy }} metros</mat-error>
            }
          </mat-form-field>
          <mat-slide-toggle formControlName="trackRuns" class="toggle">
            Registrar el recorrido del operario
          </mat-slide-toggle>
          <p class="hint">
            Guarda el trayecto mientras la ruta está iniciada, para mejorar el orden de visita. Es
            un dato personal: informa a los operarios antes de activarlo.
          </p>
        }
        <div aria-live="assertive">
          @if (error(); as message) {
            <p class="error">{{ message }}</p>
          }
        </div>
      </mat-dialog-content>
      <mat-dialog-actions align="end">
        <button mat-button type="button" mat-dialog-close>Cancelar</button>
        <button mat-flat-button type="submit" [disabled]="saving() || !current.hasValue()">
          Guardar
        </button>
      </mat-dialog-actions>
    </form>
  `,
  styles: `
    mat-form-field {
      margin-top: 16px;
    }

    .toggle {
      display: block;
      margin-top: 16px;
    }

    .hint {
      margin: 4px 0 0;
      color: var(--mat-sys-on-surface-variant);
      font: var(--mat-sys-body-small);
    }
  `,
})
export class GeoSettingsDialog {
  private readonly http = inject(HttpClient);
  private readonly status = inject(GeoStatus);
  private readonly dialogRef = inject<MatDialogRef<GeoSettingsDialog, GeoSettings>>(MatDialogRef);

  protected readonly minAccuracy = MIN_ACCURACY_METERS;
  protected readonly maxAccuracy = MAX_ACCURACY_METERS;
  protected readonly current = httpResource<GeoSettings>(() => GEO_SETTINGS_URL);
  protected readonly form = inject(NonNullableFormBuilder).group({
    enabled: [false],
    trackRuns: [false],
    requireMeterPhoto: [true],
    minAccuracyMeters: [
      10,
      [
        Validators.required,
        Validators.min(MIN_ACCURACY_METERS),
        Validators.max(MAX_ACCURACY_METERS),
      ],
    ],
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (this.current.hasValue()) {
        const { enabled, trackRuns, requireMeterPhoto, minAccuracyMeters } = this.current.value();
        this.form.setValue({ enabled, trackRuns, requireMeterPhoto, minAccuracyMeters });
      }
    });
  }

  protected submit(): void {
    const settings = this.form.getRawValue();
    // Apagado solo se envía el interruptor: las opciones quedan como estaban para cuando se vuelva a activar
    const request: GeoSettingsRequest = settings.enabled ? settings : { enabled: false };
    if (settings.enabled && this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    this.saving.set(true);
    this.error.set(null);
    this.http.put<GeoSettings>(GEO_SETTINGS_URL, request).subscribe({
      next: (saved) => {
        this.status.reload();
        this.dialogRef.close(saved);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), {
            403: 'Solo el administrador del prestador cambia esta configuración.',
          }),
        );
      },
    });
  }
}
