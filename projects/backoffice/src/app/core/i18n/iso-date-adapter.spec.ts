import { TestBed } from '@angular/core/testing';
import { DateAdapter } from '@angular/material/core';
import { IsoDateAdapter, provideIsoDates } from './iso-date-adapter';

describe('IsoDateAdapter', () => {
  let adapter: IsoDateAdapter;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideIsoDates()] });
    adapter = TestBed.inject(DateAdapter) as IsoDateAdapter;
    adapter.setLocale('es-CO');
  });

  it('lee lo que se escribe en Colombia (día/mes/año) y el ISO del backend', () => {
    expect(adapter.parse('01/02/2027')).toBe('2027-02-01');
    expect(adapter.parse('1-2-2027')).toBe('2027-02-01');
    expect(adapter.parse('2027-02-01')).toBe('2027-02-01');
    expect(adapter.parse('')).toBeNull();
    expect(adapter.isValid(adapter.parse('31/02/2027') as string)).toBe(false);
    expect(adapter.isValid(adapter.parse('mañana') as string)).toBe(false);
  });

  it('muestra día/mes/año en el campo y nombres en español en el calendario', () => {
    expect(adapter.format('2027-02-01', 'dd/MM/yyyy')).toBe('01/02/2027');
    expect(adapter.format('2027-02-01', { year: 'numeric', month: 'long' })).toContain('febrero');
    expect(adapter.getDayOfWeekNames('long')[0]).toBe('domingo');
    expect(adapter.getDayOfWeek('2027-02-01')).toBe(1);
  });

  it('suma meses sin pasarse del último día y sin correrse por la zona horaria', () => {
    expect(adapter.addCalendarMonths('2027-01-31', 1)).toBe('2027-02-28');
    expect(adapter.addCalendarYears('2028-02-29', 1)).toBe('2029-02-28');
    expect(adapter.addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(adapter.getNumDaysInMonth('2028-02-10')).toBe(29);
    expect(adapter.createDate(2027, 0, 15)).toBe('2027-01-15');
  });

  it('un campo vacío no tiene fecha', () => {
    expect(adapter.deserialize('')).toBeNull();
    expect(adapter.deserialize('2027-01-15')).toBe('2027-01-15');
  });
});
