import { EnvironmentProviders, inject, Injectable, makeEnvironmentProviders } from '@angular/core';
import {
  DateAdapter,
  MAT_DATE_FORMATS,
  MAT_DATE_LOCALE,
  MatDateFormats,
} from '@angular/material/core';

const ISO = /^(\d{4})-(\d{2})-(\d{2})$/;
/** Lo que escribe la gente en Colombia: día, mes y año; acepta «/», «-» o «.» entre ellos. */
const DAY_MONTH_YEAR = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/;
const INVALID = 'fecha-no-valida';
/** Formato del texto del campo: «01/02/2027». */
const INPUT_FORMAT = 'dd/MM/yyyy';

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

function toIso(date: Date): string {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Fechas del calendario de Material como texto ISO («2027-01-31»), el mismo que envía y recibe el backend: los
 * formularios guardan y prellenan el texto tal cual, sin convertir a `Date` ni correrse un día por la zona
 * horaria. En el campo se muestra y se escribe día/mes/año.
 */
@Injectable()
export class IsoDateAdapter extends DateAdapter<string> {
  constructor() {
    super();
    this.setLocale(inject(MAT_DATE_LOCALE, { optional: true }) ?? 'es-CO');
  }

  getYear(date: string): number {
    return Number(date.slice(0, 4));
  }

  getMonth(date: string): number {
    return Number(date.slice(5, 7)) - 1;
  }

  getDate(date: string): number {
    return Number(date.slice(8, 10));
  }

  getDayOfWeek(date: string): number {
    return this.toLocalDate(date).getDay();
  }

  getMonthNames(style: 'long' | 'short' | 'narrow'): string[] {
    const format = new Intl.DateTimeFormat(this.locale, { month: style, timeZone: 'UTC' });
    return Array.from({ length: 12 }, (_, month) => format.format(Date.UTC(2017, month, 1)));
  }

  getDateNames(): string[] {
    return Array.from({ length: 31 }, (_, index) => String(index + 1));
  }

  getDayOfWeekNames(style: 'long' | 'short' | 'narrow'): string[] {
    const format = new Intl.DateTimeFormat(this.locale, { weekday: style, timeZone: 'UTC' });
    // El 1 de enero de 2017 fue domingo: el índice 0 es domingo, como espera Material
    return Array.from({ length: 7 }, (_, day) => format.format(Date.UTC(2017, 0, day + 1)));
  }

  getYearName(date: string): string {
    return String(this.getYear(date));
  }

  /** Los calendarios en Colombia empiezan el domingo. */
  getFirstDayOfWeek(): number {
    return 0;
  }

  getNumDaysInMonth(date: string): number {
    return new Date(this.getYear(date), this.getMonth(date) + 1, 0).getDate();
  }

  clone(date: string): string {
    return date;
  }

  createDate(year: number, month: number, date: number): string {
    const created = new Date(year, month, date);
    if (created.getMonth() !== month || created.getDate() !== date) {
      throw Error(`Fecha no válida: ${year}-${month + 1}-${date}`);
    }
    created.setFullYear(year);
    return toIso(created);
  }

  today(): string {
    return toIso(new Date());
  }

  /** Acepta día/mes/año o ISO; vacío es `null` y lo demás, una fecha no válida. */
  parse(value: unknown): string | null {
    if (value instanceof Date) {
      return toIso(value);
    }
    if (typeof value !== 'string' || value.trim() === '') {
      return null;
    }
    const text = value.trim();
    if (ISO.test(text)) {
      return this.isValid(text) ? text : this.invalid();
    }
    const parts = DAY_MONTH_YEAR.exec(text);
    if (!parts) {
      return this.invalid();
    }
    const [day, month, year] = [Number(parts[1]), Number(parts[2]), Number(parts[3])];
    try {
      return this.createDate(year, month - 1, day);
    } catch {
      return this.invalid();
    }
  }

  format(date: string, displayFormat: unknown): string {
    if (!this.isValid(date)) {
      return '';
    }
    if (displayFormat === INPUT_FORMAT) {
      return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
    }
    const utc = Date.UTC(this.getYear(date), this.getMonth(date), this.getDate(date));
    return new Intl.DateTimeFormat(this.locale, {
      ...(displayFormat as Intl.DateTimeFormatOptions),
      timeZone: 'UTC',
    }).format(utc);
  }

  addCalendarYears(date: string, years: number): string {
    return this.addCalendarMonths(date, years * 12);
  }

  /** Del 31 de enero, un mes después es el último día de febrero, como en el adaptador de Material. */
  addCalendarMonths(date: string, months: number): string {
    const target = new Date(this.getYear(date), this.getMonth(date) + months, 1);
    const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(this.getDate(date), lastDay));
    return toIso(target);
  }

  addCalendarDays(date: string, days: number): string {
    return toIso(new Date(this.getYear(date), this.getMonth(date), this.getDate(date) + days));
  }

  toIso8601(date: string): string {
    return date;
  }

  /** Un campo vacío no es una fecha no válida: no tiene fecha. */
  override deserialize(value: unknown): string | null {
    return value === '' ? null : super.deserialize(value);
  }

  isDateInstance(value: unknown): boolean {
    return typeof value === 'string' && (ISO.test(value) || value === INVALID);
  }

  isValid(date: string): boolean {
    if (typeof date !== 'string' || !ISO.test(date)) {
      return false;
    }
    return toIso(this.toLocalDate(date)) === date;
  }

  invalid(): string {
    return INVALID;
  }

  private toLocalDate(date: string): Date {
    const parsed = new Date(this.getYear(date), this.getMonth(date), this.getDate(date));
    parsed.setFullYear(this.getYear(date));
    return parsed;
  }
}

export const ISO_DATE_FORMATS: MatDateFormats = {
  parse: { dateInput: INPUT_FORMAT },
  display: {
    dateInput: INPUT_FORMAT,
    monthLabel: { month: 'short' },
    monthYearLabel: { year: 'numeric', month: 'short' },
    dateA11yLabel: { year: 'numeric', month: 'long', day: 'numeric' },
    monthYearA11yLabel: { year: 'numeric', month: 'long' },
  },
};

/**
 * Fechas del calendario de Material como texto ISO, con nombres de meses y días en español. Los textos de los
 * botones del calendario se traducen en `shared/ui/datepicker`, que solo cargan las pantallas que lo usan: el
 * módulo del calendario pesa ~90 kB y no debe ir en el paquete inicial.
 */
export function provideIsoDates(): EnvironmentProviders {
  return makeEnvironmentProviders([
    { provide: DateAdapter, useClass: IsoDateAdapter },
    { provide: MAT_DATE_FORMATS, useValue: ISO_DATE_FORMATS },
  ]);
}
