import { CurrencyPipe, DatePipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { filter, switchMap } from 'rxjs';
import { Notifier } from '../../../core/ui/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { SCHEDULED_CHARGE_STATUS_LABELS, ScheduledCharge } from '../invoice.models';
import { InvoicesApi, SCHEDULED_CHARGES_URL } from '../invoices-api';
import { ScheduledChargeDialog } from '../scheduled-charge-dialog/scheduled-charge-dialog';

/**
 * Otros cobros programados de un suscriptor: un cobro suelto (la multa por no asistir a una reunión) que la oficina
 * deja listo y su próxima factura ya trae. Se muestra en la ficha del suscriptor.
 */
@Component({
  selector: 'aq-scheduled-charges',
  imports: [CurrencyPipe, DatePipe, MatButtonModule, MatIconModule],
  templateUrl: './scheduled-charges.html',
  styleUrl: './scheduled-charges.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ScheduledCharges {
  private readonly api = inject(InvoicesApi);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);

  readonly subscriberId = input.required<string>();
  /** El rol permite agregar y quitar, y el suscriptor está activo. */
  readonly editable = input(false);

  protected readonly charges = httpResource<ScheduledCharge[]>(() => ({
    url: SCHEDULED_CHARGES_URL,
    params: { subscriberId: this.subscriberId() },
  }));
  protected readonly statusLabels = SCHEDULED_CHARGE_STATUS_LABELS;

  protected add(): void {
    this.dialog
      .open<ScheduledChargeDialog, string, ScheduledCharge>(ScheduledChargeDialog, {
        data: this.subscriberId(),
        width: '480px',
      })
      .afterClosed()
      .subscribe((created) => {
        if (created) {
          this.charges.reload();
          this.notifier.success('Cobro agregado: va en la próxima factura del suscriptor');
        }
      });
  }

  protected remove(charge: ScheduledCharge): void {
    const data: ConfirmDialogData = {
      title: `Quitar «${charge.description}»`,
      message: 'Aún no se ha facturado: no se cobrará en la próxima factura.',
      confirmLabel: 'Quitar cobro',
      danger: true,
    };
    this.dialog
      .open(ConfirmDialog, { data, width: '440px' })
      .afterClosed()
      .pipe(
        filter((confirmed) => confirmed === true),
        switchMap(() => this.api.removeScheduledCharge(charge.id)),
      )
      .subscribe({
        next: () => {
          this.charges.reload();
          this.notifier.success('Cobro quitado');
        },
        error: (error: unknown) =>
          this.notifier.apiError(error, {
            403: 'Tu rol solo permite consultar.',
            409: 'Este cobro ya se había quitado.',
            422: 'Este cobro ya se facturó: corrígelo en los otros cobros de su factura.',
          }),
      });
  }
}
