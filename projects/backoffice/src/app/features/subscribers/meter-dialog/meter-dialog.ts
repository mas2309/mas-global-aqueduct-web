import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  effect,
  inject,
  signal,
  untracked,
} from '@angular/core';
import {
  FormControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { map, of, switchMap } from 'rxjs';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import { ServiceType } from '../../organizations/organization.models';
import { unitOf } from '../../tariffs/tariff.models';
import { InitialReading, Property } from '../subscriber.models';
import { initialReadingUrl, SubscribersApi } from '../subscribers-api';

export interface MeterDialogData {
  propertyId: string;
  serviceType: ServiceType;
  /** Medidor actual, si el servicio ya está conectado. */
  currentMeter: string | null;
  /** `true` si el servicio ya está conectado y solo se cambia el medidor. */
  connected: boolean;
}

/**
 * Conecta un servicio medido a un predio o cambia su medidor. El medidor es opcional: sin él, el servicio se
 * factura con cargo fijo o consumo promedio. También pide lo que marca hoy el medidor: en un acueducto que ya
 * tenía historia la primera lectura no parte de 0. Devuelve el predio actualizado.
 */
@Component({
  selector: 'aq-meter-dialog',
  imports: [
    ReactiveFormsModule,
    MatDialogModule,
    MatFormFieldModule,
    MatInputModule,
    MatButtonModule,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <h2 mat-dialog-title>
      {{ data.connected ? 'Cambiar medidor de' : 'Conectar' }} {{ serviceLabel }}
    </h2>
    <form [formGroup]="form" (ngSubmit)="submit()" novalidate>
      <mat-dialog-content>
        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Serial del medidor (opcional)</mat-label>
          <input matInput formControlName="meterSerial" cdkFocusInitial autocomplete="off" />
          <mat-hint>Déjalo vacío si el predio no tiene medidor</mat-hint>
          @if (form.controls.meterSerial.invalid) {
            <mat-error>Máximo 40 caracteres</mat-error>
          }
        </mat-form-field>

        @if (initialEditable()) {
          <mat-form-field appearance="outline" class="full-width">
            <mat-label>Lectura actual del medidor (opcional)</mat-label>
            <input matInput type="number" min="0" step="any" formControlName="initialReading" />
            <span matTextSuffix>{{ unit }}</span>
            <mat-hint>
              Lo que marca hoy. La primera lectura parte de aquí; vacía, parte de 0.
            </mat-hint>
            @if (form.controls.initialReading.invalid) {
              <mat-error>Debe ser cero o más</mat-error>
            }
          </mat-form-field>
        } @else if (initial.hasValue()) {
          <p class="muted">
            El predio ya tiene lecturas: si cambias el medidor, registra la primera lectura del
            nuevo con «Medidor cambiado».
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
        <button mat-flat-button type="submit" [disabled]="saving() || initial.isLoading()">
          {{ data.connected ? 'Guardar' : 'Conectar' }}
        </button>
      </mat-dialog-actions>
    </form>
  `,
})
export class MeterDialog {
  private readonly api = inject(SubscribersApi);
  private readonly dialogRef = inject<MatDialogRef<MeterDialog, Property>>(MatDialogRef);
  protected readonly data = inject<MeterDialogData>(MAT_DIALOG_DATA);

  protected readonly serviceLabel = SERVICE_LABELS[this.data.serviceType].toLowerCase();
  protected readonly unit = unitOf(this.data.serviceType);
  protected readonly form = inject(NonNullableFormBuilder).group({
    meterSerial: [this.data.currentMeter ?? '', Validators.maxLength(40)],
    initialReading: new FormControl<number | null>(null, Validators.min(0)),
  });
  /** Un servicio ya conectado puede tener lectura inicial o lecturas: se consulta. Uno nuevo no tiene. */
  protected readonly initial = httpResource<InitialReading>(() =>
    this.data.connected
      ? initialReadingUrl(this.data.propertyId, this.data.serviceType)
      : undefined,
  );
  /** Se pide mientras el predio no tenga lecturas: después, la anterior es la última lectura. */
  protected readonly initialEditable = signal(!this.data.connected);
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (!this.initial.hasValue()) {
        return;
      }
      const { value, editable } = this.initial.value();
      untracked(() => {
        this.initialEditable.set(editable);
        this.form.controls.initialReading.setValue(value);
      });
    });
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const { meterSerial, initialReading } = this.form.getRawValue();
    const loaded = this.initial.hasValue() ? this.initial.value().value : null;
    // Solo se guarda si se escribió y cambió: vacía, la primera lectura parte de 0 (o de la ya cargada)
    const reading =
      this.initialEditable() && initialReading !== null && initialReading !== loaded
        ? initialReading
        : null;
    this.saving.set(true);
    this.error.set(null);
    this.api
      .connectService(this.data.propertyId, this.data.serviceType, meterSerial.trim() || null)
      .pipe(
        switchMap((property) =>
          reading === null
            ? of(property)
            : this.api
                .setInitialReading(this.data.propertyId, this.data.serviceType, reading)
                .pipe(map(() => property)),
        ),
      )
      .subscribe({
        next: (property) => this.dialogRef.close(property),
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              400: 'Revisa la lectura del medidor: debe ser cero o más.',
              403: 'Tu rol solo permite consultar.',
              409: 'Ese medidor ya está instalado en otro predio.',
              422: 'El prestador no ofrece este servicio, o el predio ya tiene lecturas.',
            }),
          );
        },
      });
  }
}
