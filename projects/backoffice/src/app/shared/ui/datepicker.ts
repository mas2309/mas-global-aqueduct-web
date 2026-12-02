import { Directive, inject } from '@angular/core';
import { MatDatepickerIntl, MatDatepickerModule } from '@angular/material/datepicker';

const SPANISH_LABELS: Partial<MatDatepickerIntl> = {
  calendarLabel: 'Calendario',
  openCalendarLabel: 'Abrir calendario',
  closeCalendarLabel: 'Cerrar calendario',
  prevMonthLabel: 'Mes anterior',
  nextMonthLabel: 'Mes siguiente',
  prevYearLabel: 'Año anterior',
  nextYearLabel: 'Año siguiente',
  prevMultiYearLabel: '24 años anteriores',
  nextMultiYearLabel: '24 años siguientes',
  switchToMonthViewLabel: 'Elegir fecha',
  switchToMultiYearViewLabel: 'Elegir mes y año',
  startDateLabel: 'Fecha inicial',
  endDateLabel: 'Fecha final',
};

/**
 * Traduce los botones del calendario la primera vez que se muestra uno. Se aplica sola a cada `mat-datepicker`;
 * así el calendario se carga con las pantallas que lo usan y no en el paquete inicial.
 */
// Se engancha al elemento de Material a propósito: así ninguna pantalla tiene que acordarse de ponerla
// eslint-disable-next-line @angular-eslint/directive-selector
@Directive({ selector: 'mat-datepicker' })
export class SpanishDatepicker {
  constructor() {
    const intl = inject(MatDatepickerIntl);
    if (intl.calendarLabel !== SPANISH_LABELS.calendarLabel) {
      Object.assign(intl, SPANISH_LABELS);
      intl.changes.next();
    }
  }
}

/**
 * Calendario de Material en español. Las fechas son texto ISO («2027-01-31»), como las del backend: ver
 * `provideIsoDates`. Uso: `<input matInput [matDatepicker]="picker">`, `<mat-datepicker-toggle matIconSuffix
 * [for]="picker" />` y `<mat-datepicker #picker />`.
 */
export const DATEPICKER = [MatDatepickerModule, SpanishDatepicker] as const;
