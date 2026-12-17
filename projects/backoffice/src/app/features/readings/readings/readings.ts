import { CurrencyPipe } from '@angular/common';
import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { RouterLink } from '@angular/router';
import { filter, Observable, switchMap } from 'rxjs';
import { SessionStore } from '../../../core/auth/session-store';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import { Notifier } from '../../../core/ui/notifier';
import { ConfirmDialog, ConfirmDialogData } from '../../../shared/ui/confirm-dialog';
import { saveFile } from '../../../shared/ui/save-file';
import { GeoSettingsDialog } from '../../geo/geo-settings-dialog/geo-settings-dialog';
import { GeoStatus } from '../../geo/geo-status';
import { GeoSettings } from '../../geo/geo.models';
import {
  READING_ROUTES_URL,
  ReadingRoute,
  RouteStop,
} from '../../geo/reading-routes/reading-routes.models';
import { DeliveryDialog, DeliveryDialogData } from '../../invoices/delivery-dialog/delivery-dialog';
import { Invoice } from '../../invoices/invoice.models';
import { InvoicesApi } from '../../invoices/invoices-api';
import { Organization, SERVICE_TYPES, ServiceType } from '../../organizations/organization.models';
import { METERED_SERVICES } from '../../subscribers/subscriber.models';
import { CURRENT_ORGANIZATION_URL } from '../../subscribers/subscribers-api';
import { Tariff, unitOf } from '../../tariffs/tariff.models';
import { TARIFFS_URL } from '../../tariffs/tariffs-api';
import { FirstPeriod, OpenPeriodDialog } from '../open-period-dialog/open-period-dialog';
import { ReadingRow } from '../reading-row/reading-row';
import { BillingPeriod, nextPeriod, periodLabel, Reading, RouteEntry } from '../reading.models';
import { PERIODS_URL, ReadingsApi } from '../readings-api';

/**
 * Lecturas del periodo: la ruta completa de medidores con su lectura anterior, para digitar la actual. Sirve tanto
 * para capturar en oficina desde la planilla del fontanero como para revisar lo que llegue de la app móvil.
 */
@Component({
  selector: 'aq-readings',
  imports: [
    CurrencyPipe,
    FormsModule,
    RouterLink,
    ReadingRow,
    MatButtonModule,
    MatIconModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatProgressBarModule,
  ],
  templateUrl: './readings.html',
  styleUrl: './readings.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Readings {
  private readonly api = inject(ReadingsApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly dialog = inject(MatDialog);
  private readonly notifier = inject(Notifier);
  protected readonly session = inject(SessionStore);
  protected readonly geo = inject(GeoStatus);

  private readonly organization = httpResource<Organization>(() => CURRENT_ORGANIZATION_URL);
  /** Servicios medidos que ofrece el prestador. */
  protected readonly services = computed<ServiceType[]>(() => {
    const offered = this.organization.hasValue() ? this.organization.value().services : [];
    return SERVICE_TYPES.filter(
      (service) => offered.includes(service) && METERED_SERVICES.has(service),
    );
  });
  /** Aseo, alcantarillado: no tienen lectura y se facturan al cerrar el periodo. */
  private readonly hasUnmeteredServices = computed(
    () =>
      this.organization.hasValue() &&
      this.organization.value().services.some((service) => !METERED_SERVICES.has(service)),
  );
  protected readonly service = signal<ServiceType | null>(null);

  protected readonly periods = httpResource<BillingPeriod[]>(() => PERIODS_URL);
  protected readonly periodId = signal<string | null>(null);
  protected readonly period = computed(() => {
    const periods = this.periods.hasValue() ? this.periods.value() : [];
    return periods.find((period) => period.id === this.periodId()) ?? null;
  });
  /** El más reciente: de él depende si se puede abrir otro. */
  protected readonly latest = computed(() =>
    this.periods.hasValue() ? (this.periods.value()[0] ?? null) : null,
  );

  protected readonly route = httpResource<RouteEntry[]>(() => {
    const periodId = this.periodId();
    const serviceType = this.service();
    return periodId && serviceType
      ? { url: `${PERIODS_URL}/${periodId}/route`, params: { serviceType } }
      : undefined;
  });

  /** Con «Mapas y rutas» activo, la lista se puede ver por ruta de lectura y en su orden de visita. */
  protected readonly readingRoutes = httpResource<ReadingRoute[]>(() =>
    this.geo.enabled() ? READING_ROUTES_URL : undefined,
  );
  protected readonly readingRouteId = signal<string | null>(null);
  private readonly routeStops = httpResource<RouteStop[]>(() => {
    const id = this.readingRouteId();
    return id && this.geo.enabled() ? `${READING_ROUTES_URL}/${id}/stops` : undefined;
  });
  /** Predio → posición en la ruta elegida; null si se ven todos. */
  private readonly sequenceOf = computed(() =>
    this.readingRouteId() && this.routeStops.hasValue()
      ? new Map(this.routeStops.value().map((stop) => [stop.point.propertyId, stop.sequence]))
      : null,
  );

  protected readonly searchText = signal('');
  protected readonly onlyPending = signal(false);
  protected readonly entries = computed(() => {
    const text = this.searchText().trim().toLowerCase();
    const all = this.route.hasValue() ? this.route.value() : [];
    const sequence = this.sequenceOf();
    const inRoute = sequence
      ? all
          .filter((entry) => sequence.has(entry.propertyId))
          .sort((a, b) => sequence.get(a.propertyId)! - sequence.get(b.propertyId)!)
      : all;
    return inRoute.filter(
      (entry) =>
        (!this.onlyPending() || entry.reading === null) &&
        (!text ||
          entry.subscriberName.toLowerCase().includes(text) ||
          String(entry.subscriberCode).includes(text) ||
          entry.address.toLowerCase().includes(text) ||
          (entry.sector ?? '').toLowerCase().includes(text) ||
          (entry.meterSerial ?? '').toLowerCase().includes(text)),
    );
  });
  protected readonly total = computed(() =>
    this.route.hasValue() ? this.route.value().length : 0,
  );
  protected readonly done = computed(() =>
    this.route.hasValue() ? this.route.value().filter((entry) => entry.reading !== null).length : 0,
  );
  protected readonly unusual = computed(() =>
    this.route.hasValue() ? this.route.value().filter((entry) => entry.reading?.unusual).length : 0,
  );
  /** Solo si el perfil regulatorio exige revisar: estas lecturas no se facturan y frenan el cierre. */
  protected readonly toReview = computed(() =>
    this.route.hasValue()
      ? this.route.value().filter((entry) => entry.reading?.reviewStatus === 'PENDING').length
      : 0,
  );
  /** Sin tarifa vigente no se puede facturar la lectura, así que el servidor tampoco la registra. */
  private readonly tariffs = httpResource<Tariff[]>(() => {
    const serviceType = this.service();
    return serviceType ? { url: TARIFFS_URL, params: { serviceType } } : undefined;
  });
  protected readonly missingTariff = computed(
    () => this.tariffs.hasValue() && !this.tariffs.value().some((tariff) => tariff.inEffect),
  );

  /** Cada lectura genera su factura: se muestran junto a la ruta. */
  private readonly invoices = httpResource<Invoice[]>(() => {
    const periodId = this.periodId();
    return periodId ? `${PERIODS_URL}/${periodId}/invoices` : undefined;
  });
  private readonly invoiceByProperty = computed(() => {
    const all = this.invoices.hasValue() ? this.invoices.value() : [];
    return new Map(
      all
        .filter((invoice) => invoice.serviceType === this.service())
        .map((invoice) => [invoice.propertyId, invoice]),
    );
  });
  protected readonly billed = computed(() =>
    [...this.invoiceByProperty().values()].reduce((sum, invoice) => sum + invoice.total, 0),
  );

  protected readonly editable = computed(
    () =>
      this.period()?.status === 'OPEN' &&
      this.session.canOperateOrganization() &&
      !this.missingTariff(),
  );
  protected readonly unit = computed(() => unitOf(this.service() ?? 'WATER'));

  protected readonly serviceLabels = SERVICE_LABELS;
  protected readonly periodLabel = periodLabel;

  constructor() {
    // Por defecto, el periodo más reciente y el primer servicio medido
    effect(() => {
      const latest = this.latest();
      if (latest && this.periodId() === null) {
        this.periodId.set(latest.id);
      }
    });
    effect(() => {
      const services = this.services();
      if (services.length > 0 && this.service() === null) {
        this.service.set(services[0]);
      }
    });
  }

  protected nextLabel(period: BillingPeriod): string {
    return periodLabel(nextPeriod(period));
  }

  /** Activa o apaga la georreferenciación y las rutas de lectura del prestador. */
  protected openGeoSettings(): void {
    this.dialog
      .open<GeoSettingsDialog, void, GeoSettings>(GeoSettingsDialog, { width: '480px' })
      .afterClosed()
      .pipe(filter((saved) => saved !== undefined))
      .subscribe((saved) =>
        this.notifier.success(
          saved.enabled ? 'Mapas y rutas activados' : 'Mapas y rutas desactivados',
        ),
      );
  }

  /** El primer periodo se elige; los demás siguen al anterior y conservan su periodicidad. */
  protected openPeriod(): void {
    const latest = this.latest();
    const which: Observable<FirstPeriod> = latest
      ? this.confirm({
          title: `Abrir ${this.nextLabel(latest)}`,
          message: 'Se abre el siguiente periodo para registrar sus lecturas.',
          confirmLabel: 'Abrir periodo',
        }).pipe(switchMap(() => [nextPeriod(latest)]))
      : this.dialog
          .open<OpenPeriodDialog, void, FirstPeriod>(OpenPeriodDialog, { width: '440px' })
          .afterClosed()
          .pipe(filter((period) => period !== undefined));
    which
      .pipe(
        switchMap((period) =>
          this.api.openPeriod(period.year, period.month, latest ? undefined : period.months),
        ),
      )
      .subscribe({
        next: (opened) => {
          this.periodId.set(opened.id);
          this.periods.reload();
          this.notifier.success(`Periodo ${periodLabel(opened)} abierto`);
        },
        error: (error: unknown) =>
          this.notifier.apiError(error, {
            403: 'Solo el administrador del prestador abre y cierra periodos.',
            409: 'Ese periodo ya existe.',
            422: 'Cierra el periodo abierto antes de abrir el siguiente.',
          }),
      });
  }

  protected closePeriod(period: BillingPeriod): void {
    const pending = this.total() - this.done();
    this.confirm({
      title: `Cerrar ${periodLabel(period)}`,
      message:
        (pending > 0 ? `Quedan ${pending} medidores sin lectura. ` : '') +
        'Al cerrar, las lecturas quedan en firme y ya no se pueden modificar.' +
        (this.hasUnmeteredServices()
          ? ' También se facturan los servicios sin medidor (aseo, alcantarillado).'
          : ''),
      confirmLabel: 'Cerrar periodo',
      danger: true,
    })
      .pipe(switchMap(() => this.api.closePeriod(period.id)))
      .subscribe({
        next: () => {
          this.periods.reload();
          this.notifier.success(`Periodo ${periodLabel(period)} cerrado`);
        },
        error: (error: unknown) =>
          this.notifier.apiError(error, {
            403: 'Solo el administrador del prestador abre y cierra periodos.',
            422:
              'No se puede cerrar: hay lecturas con desviación por revisar, o falta la tarifa vigente de un ' +
              'servicio sin medidor (aseo o alcantarillado).',
          }),
      });
  }

  /** Todas las facturas del periodo (de todos los servicios) en un PDF, para imprimirlas y repartirlas. */
  protected downloadInvoices(period: BillingPeriod): void {
    this.invoicesApi.periodPdf(period.id).subscribe({
      next: (pdf) =>
        saveFile(pdf, `facturas-${period.year}-${String(period.month).padStart(2, '0')}.pdf`),
      error: (error: unknown) =>
        this.notifier.apiError(error, { 422: 'Este periodo aún no tiene facturas.' }),
    });
  }

  /** Reparto masivo: registra la entrega de las facturas del periodo que aún no la tienen. */
  protected deliverInvoices(period: BillingPeriod): void {
    const data: DeliveryDialogData = {
      title: `Registrar la entrega de ${periodLabel(period)}`,
      message: 'Aplica a las facturas del periodo que aún no tienen entrega registrada.',
    };
    this.dialog
      .open<DeliveryDialog, DeliveryDialogData, string>(DeliveryDialog, { data, width: '440px' })
      .afterClosed()
      .pipe(
        filter((deliveredOn) => deliveredOn !== undefined),
        switchMap((deliveredOn) => this.invoicesApi.deliverPeriod(period.id, deliveredOn)),
      )
      .subscribe({
        next: ({ delivered }) => {
          this.invoices.reload();
          this.notifier.success(`${delivered} facturas con entrega registrada`);
        },
        error: (error: unknown) =>
          this.notifier.apiError(error, {
            400: 'La fecha de entrega no puede ser anterior a la emisión de la factura.',
            403: 'Tu rol solo permite consultar.',
          }),
      });
  }

  protected invoiceOf(entry: RouteEntry): Invoice | null {
    return entry.reading ? (this.invoiceByProperty().get(entry.propertyId) ?? null) : null;
  }

  /** Actualiza la fila en memoria (no se recarga toda la ruta por cada lectura) y trae la factura generada. */
  protected onChanged(entry: RouteEntry, reading: Reading | null): void {
    this.invoices.reload();
    this.route.value.update((entries) =>
      (entries ?? []).map((item) =>
        item.propertyId === entry.propertyId ? { ...item, reading } : item,
      ),
    );
  }

  private confirm(data: ConfirmDialogData): Observable<true> {
    return this.dialog
      .open(ConfirmDialog, { data, width: '440px' })
      .afterClosed()
      .pipe(filter((confirmed): confirmed is true => confirmed === true));
  }
}
