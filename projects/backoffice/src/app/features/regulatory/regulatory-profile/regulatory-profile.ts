import { HttpClient, httpResource } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { RouterLink } from '@angular/router';
import { ORGANIZATIONS_URL } from '../../organizations/organizations-api';
import { Notifier } from '../../../core/ui/notifier';
import {
  ALTITUDE_BANDS,
  ALTITUDE_LABELS,
  AltitudeBand,
  FRAMEWORK_LABELS,
  FRAMEWORKS,
  REGULATORY_PROFILE_URL,
  SEGMENT_LABELS,
  RegulatoryFramework,
  RegulatoryProfile,
  RegulatoryProfileRequest,
  RegulatoryRules,
  STRATIFICATION_LABELS,
  STRATIFICATION_SOURCES,
  StratificationSource,
} from '../regulatory.models';

const STRATA = [1, 2, 3, 4, 5, 6] as const;

/** Máximo de suscriptores del ámbito general de la Resolución CRA 1038 de 2026. */
const MAX_SMALL_SUBSCRIBERS = 5000;

/** Nombre de cada regla que el backend reporta en `customizedRules`. */
const RULE_LABELS: Record<string, string> = {
  basicConsumption: 'consumo básico',
  subsidyCaps: 'topes de subsidio',
  deviation: 'desviaciones de consumo',
  minDeliveryDaysBeforeDue: 'días de entrega antes del vencimiento',
  legalInvoiceContent: 'contenido mínimo de la factura',
  reportsToSui: 'reporte al SUI',
  contributionFloors: 'contribución mínima',
  invoiceDiscountsAllowed: 'subsidio sobre el total de la factura',
};

/**
 * Marco regulatorio del prestador y reglas que se derivan de él. Al cambiar de marco o altitud se proponen los valores
 * por defecto de la norma; todos se pueden ajustar antes de guardar. La gestiona el administrador de plataforma desde
 * la ficha del prestador: a un acueducto pequeño estas reglas no le interesan.
 */
@Component({
  selector: 'aq-regulatory-profile',
  imports: [
    RouterLink,
    ReactiveFormsModule,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
  ],
  templateUrl: './regulatory-profile.html',
  styles: `
    mat-card-content {
      padding-top: 12px;
    }
    .fields {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
      gap: 4px 12px;
    }
    .checks {
      display: flex;
      flex-direction: column;
      align-items: flex-start;
      margin-bottom: 8px;
    }
    mat-card {
      margin-bottom: 16px;
    }
    .actions {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      justify-content: flex-end;
    }
    .adjusted {
      padding: 8px 12px;
      border-radius: 8px;
      background: var(--mat-sys-secondary-container);
      color: var(--mat-sys-on-secondary-container);
    }
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RegulatoryProfilePage {
  private readonly http = inject(HttpClient);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly notifier = inject(Notifier);
  /** Parámetro de ruta `:id`: el prestador. */
  readonly id = input.required<string>();

  private readonly url = computed(() => `${ORGANIZATIONS_URL}/${this.id()}/regulatory-profile`);
  protected readonly profile = httpResource<RegulatoryProfile>(() => this.url());
  protected readonly saving = signal(false);

  protected readonly frameworks = FRAMEWORKS;
  protected readonly frameworkLabels = FRAMEWORK_LABELS;
  protected readonly segmentLabels = SEGMENT_LABELS;
  protected readonly altitudes = ALTITUDE_BANDS;
  protected readonly altitudeLabels = ALTITUDE_LABELS;
  protected readonly sources = STRATIFICATION_SOURCES;
  protected readonly sourceLabels = STRATIFICATION_LABELS;
  protected readonly strata = STRATA;

  /** Las reglas ajustadas, por su nombre, para mostrarlas junto al conteo. */
  protected adjustedRules(rules: string[]): string {
    return rules.map((rule) => RULE_LABELS[rule] ?? rule).join(', ');
  }

  protected readonly form = this.fb.group({
    framework: this.fb.control<RegulatoryFramework>('NONE'),
    altitudeBand: this.fb.control<AltitudeBand | null>(null),
    stratificationSource: this.fb.control<StratificationSource | null>(null),
    serviceAreasEnabled: [false],
    census: this.fb.group({
      waterSubscribers: this.fb.control<number | null>(null, [Validators.min(0)]),
      sewerageSubscribers: this.fb.control<number | null>(null, [Validators.min(0)]),
      ruralMajority: [false],
      onlyRural: [false],
      communityManager: [false],
      communityInFirstSegment: [false],
    }),
    rules: this.fb.group({
      basicConsumption: this.fb.control<number | null>(null, [Validators.min(0.001)]),
      caps: this.fb.group({
        s1: this.cap(),
        s2: this.cap(),
        s3: this.cap(),
        s4: this.cap(),
        s5: this.cap(),
        s6: this.cap(),
      }),
      deviation: this.fb.group({
        threshold: [40, [Validators.required, Validators.min(0)]],
        percentAtOrAbove: [35, [Validators.required, Validators.min(0.01), Validators.max(1000)]],
        percentBelow: [65, [Validators.required, Validators.min(0.01), Validators.max(1000)]],
        historyMonths: [6, [Validators.required, Validators.min(1), Validators.max(24)]],
        reviewRequired: [false],
        firstReadingCeiling: this.fb.control<number | null>(50, [Validators.min(0.001)]),
      }),
      minDeliveryDaysBeforeDue: this.fb.control<number | null>(null, [
        Validators.min(1),
        Validators.max(60),
      ]),
      legalInvoiceContent: [false],
      reportsToSui: [false],
      contributionFloors: this.fb.group({
        stratum5: this.cap(),
        stratum6: this.cap(),
        commercial: this.cap(),
        industrial: this.cap(),
      }),
      invoiceDiscountsAllowed: [true],
    }),
  });

  constructor() {
    // La altitud y las condiciones son obligatorias según el marco: se marcan en el campo antes de enviar
    this.form.controls.framework.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.syncRequired());
    effect(() => {
      if (this.profile.hasValue()) {
        const profile = this.profile.value();
        untracked(() => this.fill(profile));
      }
    });
  }

  protected get regulated(): boolean {
    return this.form.controls.framework.value !== 'NONE';
  }

  protected get needsCensus(): boolean {
    return this.form.controls.framework.value === 'SMALL_PROVIDERS';
  }

  /** Propone los valores de la norma para el marco y la altitud elegidos. */
  protected applyPreset(): void {
    const { framework, altitudeBand } = this.form.getRawValue();
    const params: Record<string, string> = altitudeBand
      ? { framework, altitudeBand }
      : { framework };
    this.http.get<RegulatoryRules>(`${REGULATORY_PROFILE_URL}/presets`, { params }).subscribe({
      next: (rules) => this.fillRules(rules),
      error: (error: unknown) => this.notifier.apiError(error),
    });
  }

  protected submit(): void {
    if (this.saving()) {
      return;
    }
    this.syncRequired();
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      this.notifier.error(this.missingMessage());
      return;
    }
    const mismatch = this.censusMismatch();
    if (mismatch) {
      this.notifier.error(mismatch);
      return;
    }
    this.saving.set(true);
    this.http.put<RegulatoryProfile>(this.url(), this.request()).subscribe({
      next: (saved) => {
        this.saving.set(false);
        this.profile.set(saved);
        const adjusted = saved.customizedRules.length;
        this.notifier.success(
          adjusted > 0
            ? `Perfil regulatorio guardado. Reglas ajustadas respecto a los valores por defecto: ${adjusted}.`
            : 'Perfil regulatorio guardado con los valores por defecto.',
        );
      },
      error: (error: unknown) => {
        this.saving.set(false);
        this.notifier.apiError(error, {
          400:
            'No se pudo guardar: un marco regulado exige la altitud, el de pequeños prestadores exige sus ' +
            'condiciones, y estas deben corresponder al marco.',
        });
      },
    });
  }

  /** Qué falta, en palabras del formulario, cuando hay campos obligatorios vacíos o fuera de rango. */
  private missingMessage(): string {
    const { altitudeBand, census } = this.form.controls;
    const missing: string[] = [];
    if (altitudeBand.invalid) {
      missing.push('la altitud del municipio');
    }
    if (census.controls.waterSubscribers.invalid) {
      missing.push('los suscriptores de acueducto');
    }
    if (census.controls.sewerageSubscribers.invalid) {
      missing.push('los suscriptores de alcantarillado (0 si no presta el servicio)');
    }
    return missing.length > 0
      ? `Falta ${missing.join(', ')}.`
      : 'Revisa los campos marcados en rojo.';
  }

  /** Las condiciones al 31 de diciembre de 2024 deben caer en el ámbito de la CRA 1038 para ese marco. */
  private censusMismatch(): string | null {
    if (!this.needsCensus) {
      return null;
    }
    const census = this.form.controls.census.getRawValue();
    if (census.communityInFirstSegment && !census.communityManager) {
      return 'Solo un gestor comunitario puede elegir la metodología del primer segmento.';
    }
    const subscribers = Math.max(census.waterSubscribers ?? 0, census.sewerageSubscribers ?? 0);
    const inScope =
      subscribers <= MAX_SMALL_SUBSCRIBERS ||
      census.ruralMajority ||
      census.onlyRural ||
      census.communityManager;
    return inScope
      ? null
      : 'Con más de 5.000 suscriptores, sin mayoría rural ni gestión comunitaria, el marco es ' +
          '«Más de 5.000 suscriptores (CRA 688)».';
  }

  /** Altitud obligatoria con un marco regulado; suscriptores obligatorios con el de pequeños prestadores. */
  private syncRequired(): void {
    const { altitudeBand, census } = this.form.controls;
    this.requireIf(altitudeBand, this.regulated);
    this.requireIf(census.controls.waterSubscribers, this.needsCensus);
    this.requireIf(census.controls.sewerageSubscribers, this.needsCensus);
  }

  private requireIf(control: AbstractControl, required: boolean): void {
    if (required) {
      control.addValidators(Validators.required);
    } else {
      control.removeValidators(Validators.required);
    }
    control.updateValueAndValidity({ emitEvent: false });
  }

  private cap() {
    return this.fb.control<number | null>(null, [Validators.min(0), Validators.max(100)]);
  }

  private fill(profile: RegulatoryProfile): void {
    this.form.patchValue({
      framework: profile.framework,
      altitudeBand: profile.altitudeBand,
      stratificationSource: profile.stratificationSource,
      serviceAreasEnabled: profile.serviceAreasEnabled,
    });
    if (profile.census) {
      this.form.controls.census.patchValue(profile.census);
    }
    this.fillRules(profile.rules);
    this.syncRequired();
  }

  private fillRules(rules: RegulatoryRules): void {
    this.form.controls.rules.patchValue({
      basicConsumption: rules.basicConsumption,
      caps: {
        s1: rules.subsidyCaps['1'] ?? null,
        s2: rules.subsidyCaps['2'] ?? null,
        s3: rules.subsidyCaps['3'] ?? null,
        s4: rules.subsidyCaps['4'] ?? null,
        s5: rules.subsidyCaps['5'] ?? null,
        s6: rules.subsidyCaps['6'] ?? null,
      },
      deviation: {
        ...rules.deviation,
        firstReadingCeiling: rules.deviation.firstReadingCeiling ?? null,
      },
      minDeliveryDaysBeforeDue: rules.minDeliveryDaysBeforeDue,
      legalInvoiceContent: rules.legalInvoiceContent,
      reportsToSui: rules.reportsToSui,
      contributionFloors: rules.contributionFloors ?? {
        stratum5: null,
        stratum6: null,
        commercial: null,
        industrial: null,
      },
      invoiceDiscountsAllowed: rules.invoiceDiscountsAllowed ?? true,
    });
  }

  private request(): RegulatoryProfileRequest {
    const value = this.form.getRawValue();
    const { caps, ...rules } = value.rules;
    const subsidyCaps: Record<string, number> = {};
    for (const stratum of STRATA) {
      const cap = caps[`s${stratum}`];
      if (cap !== null) {
        subsidyCaps[String(stratum)] = cap;
      }
    }
    const census = value.census;
    return {
      framework: value.framework,
      altitudeBand: value.altitudeBand,
      stratificationSource: value.stratificationSource,
      serviceAreasEnabled: value.serviceAreasEnabled,
      census:
        this.needsCensus && census.waterSubscribers !== null && census.sewerageSubscribers !== null
          ? {
              ...census,
              waterSubscribers: census.waterSubscribers,
              sewerageSubscribers: census.sewerageSubscribers,
            }
          : null,
      rules: { ...rules, subsidyCaps },
    };
  }
}
