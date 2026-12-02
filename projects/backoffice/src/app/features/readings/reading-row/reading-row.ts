import { CurrencyPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  inject,
  input,
  linkedSignal,
  output,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink } from '@angular/router';
import { problemMessage, toProblem } from '../../../core/api/problem';
import { SessionStore } from '../../../core/auth/session-store';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { Invoice } from '../../invoices/invoice.models';
import { ServiceType } from '../../organizations/organization.models';
import { formatCode } from '../../subscribers/subscriber.models';
import { Reading, RouteEntry } from '../reading.models';
import { ReadingsApi } from '../readings-api';
import { ReviewDialog, ReviewDialogData } from '../review-dialog/review-dialog';

/**
 * Un medidor de la ruta: muestra la lectura anterior y captura la actual. Se guarda con Enter o con el botón, y
 * muestra de inmediato el consumo y si es inusual. Cada fila guarda por separado para no perder lo ya digitado
 * si falla una.
 */
@Component({
  selector: 'aq-reading-row',
  imports: [
    CurrencyPipe,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatIconModule,
    MatTooltipModule,
  ],
  templateUrl: './reading-row.html',
  styleUrl: './reading-row.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReadingRow {
  private readonly api = inject(ReadingsApi);
  private readonly dialog = inject(MatDialog);
  /** Solo el administrador reversa pagos: es el único que puede destrabar una lectura con factura pagada. */
  protected readonly isAdmin = inject(SessionStore).canAdministerOrganization;

  readonly entry = input.required<RouteEntry>();
  readonly periodId = input.required<string>();
  readonly serviceType = input.required<ServiceType>();
  readonly unit = input('m³');
  /** Periodo abierto y rol con permiso: se puede digitar. */
  readonly editable = input(false);
  /** Factura generada por la lectura guardada, si ya se cargó. */
  readonly invoice = input<Invoice | null>(null);

  /** Lectura guardada o eliminada (`null`). */
  readonly changed = output<Reading | null>();

  /** Valor digitado; parte de la lectura ya guardada, si existe. */
  protected readonly current = linkedSignal<number | null>(
    () => this.entry().reading?.currentReading ?? null,
  );
  /** Lectura inicial: primera vez que se lee el predio, o medidor nuevo. */
  protected readonly initial = linkedSignal<number>(
    () => this.entry().reading?.previousReading ?? 0,
  );
  protected readonly meterReplaced = linkedSignal(
    () => this.entry().reading?.meterReplaced ?? false,
  );
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);

  /**
   * La factura de la lectura ya está pagada (directamente o con una posterior): la lectura no cambia. Para
   * corregirla, el administrador primero reversa el pago.
   */
  protected readonly paid = computed(() => this.invoice()?.state === 'PAID');
  /** Se puede digitar: periodo abierto, rol con permiso y factura sin pagar. */
  protected readonly canEdit = computed(() => this.editable() && !this.paid());

  /** Sin historial o con medidor nuevo, la lectura anterior la indica quien digita. */
  protected readonly needsInitial = computed(
    () => this.entry().previousReading === null || this.meterReplaced(),
  );
  protected readonly previous = computed(() =>
    this.needsInitial() ? this.initial() : (this.entry().previousReading ?? 0),
  );
  protected readonly saved = computed(() => this.entry().reading);
  protected readonly dirty = computed(() => {
    const saved = this.saved();
    return (
      this.current() !== (saved?.currentReading ?? null) ||
      this.meterReplaced() !== (saved?.meterReplaced ?? false) ||
      (saved !== null && this.needsInitial() && this.initial() !== saved.previousReading)
    );
  });
  protected readonly formatCode = formatCode;

  protected toggleMeterReplaced(): void {
    this.meterReplaced.update((value) => !value);
    this.error.set(null);
  }

  protected save(): void {
    const current = this.current();
    if (current === null || Number.isNaN(current) || !this.canEdit() || this.saving()) {
      return;
    }
    if (current < this.previous()) {
      this.error.set(this.lowerThanPrevious());
      return;
    }
    // Un consumo muy distinto a su promedio suele ser un error de digitación: se pregunta antes de guardar. Con
    // medidor nuevo no se compara: el consumo arranca de su lectura inicial.
    const consumption = current - this.previous();
    if (!this.meterReplaced() && this.isUnusual(consumption)) {
      const average = this.entry().averageConsumption;
      const unit = this.unit();
      // Sin promedio (predio sin historia) solo hay un tope: no se dice «distinto a lo normal»
      const reason =
        typeof average === 'number'
          ? `muy distinto a lo normal en este predio (su promedio es de ${average} ${unit})`
          : `más de ${this.entry().unusualAbove} ${unit}, mucho para un predio sin historial`;
      const data: ConfirmDialogData = {
        title: '¿La lectura es correcta?',
        message: `El consumo sería de ${consumption} ${unit}, ${reason}. Revisa la lectura antes de guardarla.`,
        confirmLabel: 'Sí, guardar',
      };
      this.dialog
        .open<ConfirmDialog, ConfirmDialogData, boolean>(ConfirmDialog, { data, width: '440px' })
        .afterClosed()
        .subscribe((confirmed) => {
          if (confirmed) {
            this.send(current);
          }
        });
      return;
    }
    this.send(current);
  }

  /** Fuera de lo esperado para el predio; sin historia no hay con qué comparar. */
  private isUnusual(consumption: number): boolean {
    const { unusualAbove, unusualBelow } = this.entry();
    return (
      (typeof unusualAbove === 'number' && consumption > unusualAbove) ||
      (typeof unusualBelow === 'number' && consumption < unusualBelow)
    );
  }

  private send(current: number): void {
    this.saving.set(true);
    this.error.set(null);
    this.api
      .record(this.periodId(), {
        propertyId: this.entry().propertyId,
        serviceType: this.serviceType(),
        currentReading: current,
        previousReading: this.needsInitial() ? this.initial() : undefined,
        meterReplaced: this.meterReplaced() || undefined,
      })
      .subscribe({
        next: (reading) => {
          this.saving.set(false);
          this.changed.emit(reading);
        },
        error: (error: unknown) => {
          this.saving.set(false);
          this.error.set(
            problemMessage(toProblem(error), {
              403: 'Tu rol solo permite consultar.',
              422:
                'No se pudo guardar: la lectura es menor que la anterior, su factura ya está pagada o ' +
                'el servicio no tiene tarifa vigente.',
            }),
          );
        },
      });
  }

  /** Al resolver la revisión se genera la factura. */
  protected review(): void {
    const reading = this.saved();
    if (!reading) {
      return;
    }
    this.dialog
      .open<ReviewDialog, ReviewDialogData, Reading>(ReviewDialog, {
        data: { reading, subscriberName: this.entry().subscriberName, unit: this.unit() },
        width: '480px',
      })
      .afterClosed()
      .subscribe((reviewed) => {
        if (reviewed) {
          this.changed.emit(reviewed);
        }
      });
  }

  protected remove(): void {
    const saved = this.saved();
    if (!saved || this.saving()) {
      return;
    }
    this.saving.set(true);
    this.api.delete(saved.id).subscribe({
      next: () => {
        this.saving.set(false);
        this.changed.emit(null);
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.error.set(
          problemMessage(toProblem(error), {
            422: 'No se puede eliminar: el periodo está cerrado o su factura ya está pagada.',
          }),
        );
      },
    });
  }

  private lowerThanPrevious(): string {
    return `La lectura no puede ser menor que la anterior (${this.previous()}). Si se cambió el medidor, márcalo.`;
  }
}
