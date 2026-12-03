import { MoneyInput } from '../../../shared/ui/money-input';
import { httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import {
  AbstractControl,
  FormArray,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { DATEPICKER } from '../../../shared/ui/datepicker';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { Router, RouterLink } from '@angular/router';
import { SERVICE_LABELS } from '../../../core/i18n/labels';
import { Notifier } from '../../../core/ui/notifier';
import { ServiceType } from '../../organizations/organization.models';
import {
  METERED_SERVICES,
  PROPERTY_USAGE_LABELS,
  PROPERTY_USAGES,
  PropertyUsage,
  STRATA,
} from '../../subscribers/subscriber.models';
import {
  SUBSIDY_BASE_LABELS,
  SubsidyBase,
  Tariff,
  TariffAdjustment,
  TariffRequest,
  unitOf,
} from '../tariff.models';
import { TARIFFS_URL, TariffsApi } from '../tariffs-api';
import { RegulatoryStatus } from '../../regulatory/regulatory-status';

/** Subsidio en porcentaje, subsidio en pesos al mes o contribución en porcentaje. */
type AdjustmentKind = 'SUBSIDY' | 'SUBSIDY_AMOUNT' | 'CONTRIBUTION';

/** Un porcentaje no pasa de 100; un valor en pesos no tiene ese límite. */
function percentAtMostHundred(group: AbstractControl): ValidationErrors | null {
  const { kind, value } = group.value as { kind: AdjustmentKind; value: number };
  return kind !== 'SUBSIDY_AMOUNT' && value > 100 ? { percentAboveHundred: true } : null;
}

function blockGroup(fb: NonNullableFormBuilder, upTo: number | null, pricePerUnit: number) {
  return fb.group({
    upTo: [upTo, [Validators.required, Validators.min(0.001)]],
    pricePerUnit: [pricePerUnit, [Validators.required, Validators.min(0)]],
  });
}

/**
 * @param value porcentaje, o pesos al mes en un subsidio en pesos; siempre positivo en el formulario
 * @param base  lo que cubre el subsidio; en una contribución no se usa
 */
function adjustmentGroup(
  fb: NonNullableFormBuilder,
  usage: PropertyUsage,
  stratum: number,
  kind: AdjustmentKind,
  value: number,
  base: SubsidyBase = 'FIXED_CHARGE_AND_BASIC_CONSUMPTION',
) {
  return fb.group(
    {
      usage: [usage],
      stratum: [stratum],
      kind: [kind],
      value: [value, [Validators.required, Validators.min(0.01)]],
      base: [base],
    },
    { validators: percentAtMostHundred },
  );
}

function invoiceDiscountGroup(
  fb: NonNullableFormBuilder,
  usage: PropertyUsage,
  stratum: number,
  percent: number,
) {
  return fb.group({
    usage: [usage],
    stratum: [stratum],
    percent: [percent, [Validators.required, Validators.min(0.01), Validators.max(100)]],
  });
}

/** Tipo y valor positivo con que el formulario muestra un ajuste guardado. */
function kindAndValue(adjustment: TariffAdjustment): { kind: AdjustmentKind; value: number } {
  const amount = adjustment.amount ?? null;
  if (amount !== null) {
    return { kind: 'SUBSIDY_AMOUNT', value: Math.abs(amount) };
  }
  const percent = adjustment.percent ?? 0;
  return { kind: percent < 0 ? 'SUBSIDY' : 'CONTRIBUTION', value: Math.abs(percent) };
}

type BlockGroup = ReturnType<typeof blockGroup>;
type AdjustmentGroup = ReturnType<typeof adjustmentGroup>;
type InvoiceDiscountGroup = ReturnType<typeof invoiceDiscountGroup>;

/** Primer día del mes siguiente: lo habitual es que una tarifa nueva empiece con el próximo periodo. */
function firstDayOfNextMonth(): string {
  const now = new Date();
  const year = now.getMonth() === 11 ? now.getFullYear() + 1 : now.getFullYear();
  const month = ((now.getMonth() + 1) % 12) + 1;
  return `${year}-${String(month).padStart(2, '0')}-01`;
}

/**
 * Nueva versión de la tarifa de un servicio. Parte de una copia de la vigente para que subir precios sea cambiar
 * unos números y la fecha, sin volver a escribir los rangos. Con `id` corrige una versión programada que aún no ha
 * entrado en vigencia.
 */
@Component({
  selector: 'aq-tariff-form',
  imports: [
    MoneyInput,
    ReactiveFormsModule,
    RouterLink,
    MatCardModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatButtonModule,
    DATEPICKER,
    MatIconModule,
  ],
  templateUrl: './tariff-form.html',
  styleUrl: './tariff-form.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TariffForm {
  private readonly api = inject(TariffsApi);
  private readonly router = inject(Router);
  private readonly notifier = inject(Notifier);
  private readonly fb = inject(NonNullableFormBuilder);
  /** Agregar o quitar filas de un FormArray no es una señal: hay que pedir el repintado. */
  private readonly changeDetector = inject(ChangeDetectorRef);
  /** El perfil regulatorio dice si se permite el subsidio sobre el total de la factura. */
  protected readonly allowsInvoiceDiscounts = inject(RegulatoryStatus).allowsInvoiceDiscounts;

  /** Servicio de la tarifa (query param `servicio`). */
  readonly servicio = input<ServiceType>('WATER');
  /** Área de la tarifa (query param `area`); sin ella es la tarifa general. */
  readonly area = input<string>();
  /** Versión programada a corregir (ruta `tarifas/:id/editar`); sin él se crea una versión nueva. */
  readonly id = input<string>();

  protected readonly editing = computed(() => this.id() !== undefined);
  /** La versión que se corrige, ya cargada; `null` mientras carga o al crear. */
  protected readonly revised = signal<Tariff | null>(null);
  /** La versión pedida no existe o ya entró en vigencia: no hay nada que corregir. */
  protected readonly notEditable = signal(false);

  protected readonly metered = computed(() => METERED_SERVICES.has(this.servicio()));
  protected readonly unit = computed(() => unitOf(this.servicio()));
  protected readonly serviceLabel = computed(() => SERVICE_LABELS[this.servicio()].toLowerCase());
  private readonly existing = httpResource<Tariff[]>(() => ({
    url: TARIFFS_URL,
    params: { serviceType: this.servicio() },
  }));

  protected readonly usages = PROPERTY_USAGES;
  protected readonly usageLabels = PROPERTY_USAGE_LABELS;
  protected readonly strata = STRATA;
  protected readonly subsidyBases = Object.keys(SUBSIDY_BASE_LABELS) as SubsidyBase[];
  protected readonly subsidyBaseLabels = SUBSIDY_BASE_LABELS;

  protected readonly form = this.fb.group({
    validFrom: [firstDayOfNextMonth(), Validators.required],
    fixedCharge: [0, [Validators.required, Validators.min(0)]],
    /** Rangos con límite, en orden. El último rango (sin límite) usa `lastPrice`. */
    blocks: this.fb.array<BlockGroup>([]),
    lastPrice: [0, [Validators.required, Validators.min(0)]],
    adjustments: this.fb.array<AdjustmentGroup>([]),
    invoiceDiscounts: this.fb.array<InvoiceDiscountGroup>([]),
  });
  protected readonly saving = signal(false);
  protected readonly error = signal<string | null>(null);
  private prefilled = false;

  constructor() {
    // Al editar carga la versión programada; al crear copia la más reciente como punto de partida. Una sola vez
    effect(() => {
      if (!this.existing.hasValue() || this.prefilled) {
        return;
      }
      const id = this.id();
      const versions = this.existing.value();
      untracked(() => {
        this.prefilled = true;
        if (id !== undefined) {
          const tariff = versions.find((version) => version.id === id);
          if (!tariff || tariff.inEffect || !this.isScheduled(tariff)) {
            this.notEditable.set(true);
            this.changeDetector.markForCheck();
            return;
          }
          this.revised.set(tariff);
          this.form.controls.validFrom.setValue(tariff.validFrom);
          this.copy(tariff);
          return;
        }
        const latest = versions.find(
          (tariff) => (tariff.serviceAreaId ?? undefined) === this.area(),
        );
        if (latest) {
          this.copy(latest);
        }
      });
    });
  }

  protected get blocks(): FormArray<BlockGroup> {
    return this.form.controls.blocks;
  }

  protected get adjustments(): FormArray<AdjustmentGroup> {
    return this.form.controls.adjustments;
  }

  protected addBlock(): void {
    const last = this.blocks.at(this.blocks.length - 1)?.controls.upTo.value ?? 0;
    this.blocks.push(blockGroup(this.fb, (last ?? 0) + 10, this.form.controls.lastPrice.value));
    this.changeDetector.markForCheck();
  }

  protected removeBlock(index: number): void {
    this.blocks.removeAt(index);
    this.changeDetector.markForCheck();
  }

  protected addAdjustment(): void {
    this.adjustments.push(adjustmentGroup(this.fb, 'RESIDENTIAL', 1, 'SUBSIDY', 10));
    this.changeDetector.markForCheck();
  }

  protected removeAdjustment(index: number): void {
    this.adjustments.removeAt(index);
    this.changeDetector.markForCheck();
  }

  protected get invoiceDiscounts(): FormArray<InvoiceDiscountGroup> {
    return this.form.controls.invoiceDiscounts;
  }

  protected addInvoiceDiscount(): void {
    this.invoiceDiscounts.push(invoiceDiscountGroup(this.fb, 'RESIDENTIAL', 1, 10));
    this.changeDetector.markForCheck();
  }

  protected removeInvoiceDiscount(index: number): void {
    this.invoiceDiscounts.removeAt(index);
    this.changeDetector.markForCheck();
  }

  /**
   * La fila es un subsidio de un servicio medido: entonces importa qué cubre. Sin medidor solo hay cargo fijo, y la
   * contribución siempre va sobre todo lo facturado.
   */
  protected choosesBase(adjustment: AdjustmentGroup): boolean {
    return this.metered() && adjustment.controls.kind.value !== 'CONTRIBUTION';
  }

  /** Desde qué consumo aplica el rango: el límite del anterior. */
  protected lowerLimit(index: number): number {
    return index === 0 ? 0 : (this.blocks.at(index - 1).controls.upTo.value ?? 0);
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }
    const value = this.form.getRawValue();
    const limits = value.blocks.map((block) => block.upTo ?? 0);
    if (limits.some((limit, index) => limit <= (index === 0 ? 0 : limits[index - 1]))) {
      this.error.set('Los límites de los rangos deben ir de menor a mayor.');
      return;
    }
    const revised = this.revised();
    if (this.editing() && !revised) {
      return;
    }
    const request: TariffRequest = {
      serviceType: this.servicio(),
      // Al corregir, el área es la de la versión: no cambia
      serviceAreaId: revised ? revised.serviceAreaId : this.area(),
      validFrom: value.validFrom,
      fixedCharge: value.fixedCharge,
      blocks: this.metered()
        ? [
            ...value.blocks.map((block) => ({
              upTo: block.upTo,
              pricePerUnit: block.pricePerUnit,
            })),
            { upTo: null, pricePerUnit: value.lastPrice },
          ]
        : [],
      adjustments: value.adjustments.map((adjustment) => {
        const stratum = adjustment.usage === 'RESIDENTIAL' ? adjustment.stratum : null;
        // Un servicio sin medidor solo tiene cargo fijo: el subsidio no puede cubrir más
        const base = this.metered() ? adjustment.base : 'FIXED_CHARGE_AND_BASIC_CONSUMPTION';
        switch (adjustment.kind) {
          case 'SUBSIDY_AMOUNT':
            return {
              usage: adjustment.usage,
              stratum,
              percent: null,
              amount: -adjustment.value,
              base,
            };
          case 'SUBSIDY':
            return { usage: adjustment.usage, stratum, percent: -adjustment.value, base };
          case 'CONTRIBUTION':
            return { usage: adjustment.usage, stratum, percent: adjustment.value };
        }
      }),
      // Si el perfil no lo permite no se envía: el backend rechazaría la tarifa
      invoiceDiscounts: (this.allowsInvoiceDiscounts() ? value.invoiceDiscounts : []).map(
        (discount) => ({
          usage: discount.usage,
          stratum: discount.usage === 'RESIDENTIAL' ? discount.stratum : null,
          percent: discount.percent,
        }),
      ),
    };
    this.saving.set(true);
    this.error.set(null);
    const save$ = revised ? this.api.update(revised.id, request) : this.api.create(request);
    save$.subscribe({
      next: (tariff) => {
        const saved = tariff.inEffect
          ? 'Tarifa guardada: ya está vigente'
          : revised
            ? 'Tarifa programada actualizada'
            : 'Tarifa programada';
        const warnings = tariff.contributionWarnings?.length ?? 0;
        this.notifier.success(
          warnings > 0
            ? `${saved}. Atención: ${warnings} contribución(es) por debajo del mínimo del perfil regulatorio.`
            : saved,
        );
        void this.router.navigate(['/tarifas'], { queryParams: { servicio: this.servicio() } });
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.notifier.apiError(error, {
          400:
            'Revisa la tarifa: hay un uso y estrato repetido, un valor no válido o un subsidio en ' +
            'pesos mayor que el cargo fijo.',
          403: 'Solo el administrador del prestador puede cambiar las tarifas.',
          404: 'La tarifa ya no existe: pudo haber sido eliminada.',
          409: 'Ya existe una tarifa de este servicio con esa fecha de vigencia.',
          422: revised
            ? 'La tarifa ya entró en vigencia y no se puede editar, o un subsidio supera el tope de su estrato.'
            : 'El prestador no ofrece este servicio, o un subsidio supera el tope de su estrato.',
        });
      },
    });
  }

  /** Aún no empieza: su fecha es posterior a hoy (fecha local, como la del acueducto). */
  private isScheduled(tariff: Tariff): boolean {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(
      now.getDate(),
    ).padStart(2, '0')}`;
    return tariff.validFrom > today;
  }

  private copy(tariff: Tariff): void {
    this.form.controls.fixedCharge.setValue(tariff.fixedCharge);
    tariff.blocks
      .filter((block) => block.upTo !== null)
      .forEach((block) => this.blocks.push(blockGroup(this.fb, block.upTo, block.pricePerUnit)));
    this.form.controls.lastPrice.setValue(tariff.blocks.at(-1)?.pricePerUnit ?? 0);
    tariff.adjustments.forEach((adjustment) => {
      const { kind, value } = kindAndValue(adjustment);
      this.adjustments.push(
        adjustmentGroup(
          this.fb,
          adjustment.usage,
          adjustment.stratum ?? 1,
          kind,
          value,
          adjustment.base ?? 'FIXED_CHARGE_AND_BASIC_CONSUMPTION',
        ),
      );
    });
    (tariff.invoiceDiscounts ?? []).forEach((discount) =>
      this.invoiceDiscounts.push(
        invoiceDiscountGroup(this.fb, discount.usage, discount.stratum ?? 1, discount.percent),
      ),
    );
    this.changeDetector.markForCheck();
  }
}
