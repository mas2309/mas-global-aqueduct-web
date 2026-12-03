import { HttpClient } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { RouterLink } from '@angular/router';
import { forkJoin, Observable, of, switchMap, tap } from 'rxjs';
import { Notifier } from '../../../core/ui/notifier';
import { saveFile } from '../../../shared/ui/save-file';
import { ImportResult } from '../subscriber.models';
import {
  ColumnAnalysis,
  columnLabel,
  ImportAnalysis,
  ImportAssistance,
  ImportColumns,
  ImportKind,
  ImportMapping,
} from './import-assistant.models';

type Step = 'columns' | 'values' | 'review' | 'done';

/** Errores que se listan en pantalla; los demás van en el archivo de revisión. */
export const SHOWN_ERRORS = 100;

const REVIEW_FILES: Record<ImportKind, string> = {
  subscribers: 'revision-suscriptores.csv',
  'consumption-history': 'revision-historial-consumos.csv',
  services: 'revision-servicios.csv',
};

/**
 * Carga de un archivo CSV o Excel, venga o no en la plantilla. Si ya se entiende completo va directo a la revisión;
 * si no, propone a qué columna de la carga corresponde cada columna del archivo y a qué opción cada valor (con
 * ayuda del asistente de IA cuando está activo), quien sube el archivo lo ajusta, se revisa y se importa todo o
 * nada.
 */
@Component({
  selector: 'aq-import-assistant',
  imports: [RouterLink, MatButtonModule, MatIconModule, MatProgressBarModule],
  templateUrl: './import-assistant.html',
  styleUrl: './import-assistant.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportAssistant {
  private readonly http = inject(HttpClient);
  private readonly notifier = inject(Notifier);

  readonly kind = input.required<ImportKind>();
  /** Qué se importa, en singular y plural: «suscriptor», «suscriptores». */
  readonly one = input.required<string>();
  readonly many = input.required<string>();
  readonly importLabel = input('Importar');
  /** Para el lector de pantalla: «Archivo de suscriptores». */
  readonly fileLabel = input.required<string>();
  /** Mensajes de error que dependen de la carga. */
  readonly unreadable = input.required<string>();
  readonly forbidden = input.required<string>();
  /** Enlace al terminar, p. ej. a la lista de suscriptores. */
  readonly doneLink = input<string | null>(null);
  readonly doneLinkLabel = input('');

  protected readonly label = columnLabel;
  protected readonly shownErrors = SHOWN_ERRORS;

  protected readonly file = signal<File | null>(null);
  protected readonly step = signal<Step | null>(null);
  protected readonly busy = signal(false);
  protected readonly catalog = signal<ImportColumns | null>(null);
  protected readonly analysis = signal<ImportAnalysis | null>(null);
  protected readonly assisted = signal(false);
  protected readonly questions = signal<string[]>([]);
  /** Columna del archivo → columna de la carga ('' = no cargarla). */
  protected readonly columnChoices = signal<Record<string, string>>({});
  /** Columna de la carga → (valor del archivo → opción). */
  protected readonly valueChoices = signal<Record<string, Record<string, string>>>({});
  /** Columna de la carga que el archivo no trae → el mismo valor para todas las filas. */
  protected readonly fixedValues = signal<Record<string, string>>({});
  protected readonly result = signal<ImportResult | null>(null);
  protected readonly imported = signal<number | null>(null);

  private readonly base = computed(() => `/api/v1/imports/${this.kind()}`);

  /**
   * Columnas obligatorias que ninguna columna del archivo trae y que se pueden llenar con un mismo valor (p. ej. la
   * dirección). Un grupo con varias columnas, como el medidor o el predio, identifica cada fila: no tiene valor fijo.
   */
  protected readonly fillable = computed(() => {
    const assigned = new Set(Object.values(this.columnChoices()));
    return (this.catalog()?.requiredGroups ?? [])
      .filter((group) => group.length === 1 && !assigned.has(group[0]))
      .map((group) => group[0]);
  });

  /** Grupos obligatorios sin ninguna columna asignada ni valor fijo, listos para mostrar. */
  protected readonly missing = computed(() => {
    const assigned = new Set(Object.values(this.columnChoices()));
    for (const target of this.fillable()) {
      if (this.fixedValues()[target]?.trim()) {
        assigned.add(target);
      }
    }
    return (this.catalog()?.requiredGroups ?? [])
      .filter((group) => !group.some((name) => assigned.has(name)))
      .map((group) => group.map(columnLabel).join(' o '));
  });

  /** Columnas del archivo asignadas a una de la carga con opciones, con sus valores. */
  protected readonly closedColumns = computed(() =>
    (this.analysis()?.columns ?? []).filter(
      (column) => column.target !== null && this.optionsOf(column.target).length > 0,
    ),
  );

  /** Valores sin opción: sus filas saldrán con error en la revisión. */
  protected readonly unmatched = computed(() =>
    this.closedColumns().reduce(
      (count, column) =>
        count +
        column.values.filter((value) => !this.valueChoices()[column.target!]?.[value.value]).length,
      0,
    ),
  );

  protected optionsOf(target: string): string[] {
    return this.catalog()?.columns.find((column) => column.name === target)?.options ?? [];
  }

  /**
   * Las opciones para un valor del archivo. Una columna que admite varias opciones por celda («acueducto, aseo»)
   * propone la lista: se agrega para que se vea y se pueda conservar.
   */
  protected valueOptionsOf(target: string, value: string): string[] {
    const options = this.optionsOf(target);
    const chosen = this.valueChoices()[target]?.[value];
    return chosen && !options.includes(chosen) ? [chosen, ...options] : options;
  }

  protected chooseFile(event: Event): void {
    const chosen = (event.target as HTMLInputElement).files?.[0] ?? null;
    this.file.set(chosen);
    this.step.set(null);
    this.analysis.set(null);
    this.result.set(null);
    this.imported.set(null);
    this.questions.set([]);
    this.assisted.set(false);
    this.fixedValues.set({});
    if (chosen) {
      this.start(chosen);
    }
  }

  /** Asigna una columna de la carga; si otra columna del archivo la tenía, esa queda sin cargar. */
  protected setColumn(name: string, event: Event): void {
    const target = (event.target as HTMLSelectElement).value;
    this.columnChoices.update((choices) => {
      const next: Record<string, string> = {};
      for (const [column, current] of Object.entries(choices)) {
        next[column] = target !== '' && current === target ? '' : current;
      }
      next[name] = target;
      return next;
    });
  }

  protected setFixed(target: string, event: Event): void {
    const value = (event.target as HTMLInputElement | HTMLSelectElement).value;
    this.fixedValues.update((fixed) => ({ ...fixed, [target]: value }));
  }

  protected setValue(target: string, value: string, event: Event): void {
    const option = (event.target as HTMLSelectElement).value;
    this.valueChoices.update((choices) => ({
      ...choices,
      [target]: { ...choices[target], [value]: option },
    }));
  }

  /** De las columnas a los valores, o a la revisión si ninguna columna tiene opciones. */
  protected confirmColumns(): void {
    const file = this.file();
    if (!file) {
      return;
    }
    this.busy.set(true);
    this.http
      .post<ImportAnalysis>(`${this.base()}/analyze`, this.form(file, this.mapping()))
      .subscribe({
        next: (analysis) => {
          this.busy.set(false);
          this.analysis.set(analysis);
          this.valueChoices.set(this.mergeValues(analysis));
          if (this.closedColumns().length > 0) {
            this.step.set('values');
          } else {
            this.reviewFile();
          }
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  protected backToColumns(): void {
    this.step.set('columns');
  }

  /** Revisa todas las filas sin guardar nada. */
  protected reviewFile(): void {
    this.send(true);
  }

  protected importFile(): void {
    this.send(false);
  }

  protected downloadReview(): void {
    const file = this.file();
    if (!file) {
      return;
    }
    this.http
      .post(`${this.base()}/review`, this.form(file, this.mapping()), { responseType: 'blob' })
      .subscribe({
        next: (review) => saveFile(review, REVIEW_FILES[this.kind()]),
        error: (error: unknown) => this.notifier.apiError(error),
      });
  }

  /** Primero sin asistente; solo si falta algo se le pide ayuda, para no gastar en archivos que ya se entienden. */
  private start(file: File): void {
    this.busy.set(true);
    const catalog$: Observable<ImportColumns> = this.catalog()
      ? of(this.catalog()!)
      : this.http
          .get<ImportColumns>(`${this.base()}/columns`)
          .pipe(tap((catalog) => this.catalog.set(catalog)));
    forkJoin({
      catalog: catalog$,
      analysis: this.http.post<ImportAnalysis>(`${this.base()}/analyze`, this.form(file, null)),
    })
      .pipe(
        switchMap(({ analysis }) =>
          analysis.ready
            ? of<ImportAssistance>({ analysis, assisted: false, questions: [] })
            : this.http.post<ImportAssistance>(`${this.base()}/assist`, this.form(file, null)),
        ),
      )
      .subscribe({
        next: (assistance) => {
          this.busy.set(false);
          this.show(assistance);
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  private show({ analysis, assisted, questions }: ImportAssistance): void {
    this.analysis.set(analysis);
    this.assisted.set(assisted);
    this.questions.set(questions);
    const columns: Record<string, string> = {};
    for (const column of analysis.columns) {
      columns[column.name] = analysis.proposal.columns[column.name] ?? column.target ?? '';
    }
    this.columnChoices.set(columns);
    this.fixedValues.update((fixed) => ({ ...analysis.proposal.fixed, ...fixed }));
    this.valueChoices.set(this.mergeValues(analysis));
    if (analysis.ready && analysis.columns.every(isTemplateColumn)) {
      this.reviewFile();
    } else {
      this.step.set('columns');
    }
  }

  /** Lo que ya se eligió gana; lo demás, la propuesta. */
  private mergeValues(analysis: ImportAnalysis): Record<string, Record<string, string>> {
    const merged: Record<string, Record<string, string>> = {};
    for (const column of analysis.columns) {
      if (column.target === null || column.values.length === 0) {
        continue;
      }
      const chosen = this.valueChoices()[column.target] ?? {};
      const values: Record<string, string> = {};
      for (const value of column.values) {
        values[value.value] = chosen[value.value] ?? value.suggestion ?? '';
      }
      merged[column.target] = values;
    }
    return merged;
  }

  private mapping(): ImportMapping {
    const values: Record<string, Record<string, string>> = {};
    for (const [target, byValue] of Object.entries(this.valueChoices())) {
      const chosen = Object.entries(byValue).filter(([, option]) => option !== '');
      if (chosen.length > 0) {
        values[target] = Object.fromEntries(chosen);
      }
    }
    // Solo los valores fijos de columnas que el archivo no trae: si luego se asignó una, manda la del archivo
    const fillable = new Set(this.fillable());
    const fixed = Object.fromEntries(
      Object.entries(this.fixedValues())
        .map(([target, value]) => [target, value.trim()])
        .filter(([target, value]) => fillable.has(target) && value !== ''),
    );
    return { columns: this.columnChoices(), values, fixed };
  }

  private send(validateOnly: boolean): void {
    const file = this.file();
    if (!file) {
      return;
    }
    this.busy.set(true);
    this.http
      .post<ImportResult>(this.base(), this.form(file, this.mapping()), {
        params: { validateOnly },
      })
      .subscribe({
        next: (result) => {
          this.busy.set(false);
          this.result.set(result);
          if (!validateOnly && result.errors.length === 0) {
            this.imported.set(result.imported);
            this.step.set('done');
            this.notifier.success(`${result.imported} ${this.many()} importados`);
          } else {
            this.step.set('review');
          }
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  private form(file: File, mapping: ImportMapping | null): FormData {
    const form = new FormData();
    form.append('file', file);
    if (mapping) {
      form.append('mapping', new Blob([JSON.stringify(mapping)], { type: 'application/json' }));
    }
    return form;
  }

  private fail(error: unknown): void {
    this.busy.set(false);
    this.notifier.apiError(error, {
      400: this.unreadable(),
      403: this.forbidden(),
      413: 'El archivo no puede pesar más de 5 MB.',
    });
  }
}

/** La columna ya viene como en la plantilla. */
function isTemplateColumn(column: ColumnAnalysis): boolean {
  return column.target === column.name;
}
