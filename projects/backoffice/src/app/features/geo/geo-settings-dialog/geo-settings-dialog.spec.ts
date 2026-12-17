import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { click, PageTestContext, settle, setUpPage, textOf, type } from '../../../../testing/setup';
import { GeoStatus } from '../geo-status';
import { GEO_SETTINGS_URL, GeoSettings } from '../geo.models';
import { GeoSettingsDialog } from './geo-settings-dialog';

const OFF: GeoSettings = {
  enabled: false,
  trackRuns: false,
  requireMeterPhoto: true,
  minAccuracyMeters: 10,
};

describe('GeoSettingsDialog', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<GeoSettingsDialog>;
  let element: HTMLElement;
  let close: ReturnType<typeof vi.fn>;
  let reload: ReturnType<typeof vi.fn>;

  afterEach(() => context.http.verify());

  async function open(current: GeoSettings = OFF): Promise<void> {
    close = vi.fn();
    reload = vi.fn();
    context = setUpPage({
      providers: [
        { provide: MatDialogRef, useValue: { close } },
        { provide: GeoStatus, useValue: { reload } },
      ],
    });
    fixture = TestBed.createComponent(GeoSettingsDialog);
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(GEO_SETTINGS_URL).flush(current);
    await settle();
    fixture.detectChanges();
  }

  function toggle(label: string): void {
    const toggles = Array.from(element.querySelectorAll<HTMLElement>('mat-slide-toggle'));
    const target = toggles.find((item) => textOf(item).includes(label));
    target?.querySelector<HTMLButtonElement>('button')?.click();
    fixture.detectChanges();
  }

  async function save(): Promise<void> {
    click(element, 'button[type="submit"]');
    await settle();
  }

  it('apagado solo muestra el interruptor principal', async () => {
    await open();
    expect(textOf(element)).toContain('Usar georreferenciación y rutas');
    expect(textOf(element)).not.toContain('Precisión mínima del GPS');
    expect(textOf(element)).not.toContain('Registrar el recorrido');
  });

  it('activa el módulo con sus opciones y actualiza el menú', async () => {
    await open();
    toggle('Usar georreferenciación y rutas');
    expect(textOf(element)).toContain('Precisión mínima del GPS');
    type(element, 'input[formcontrolname="minAccuracyMeters"]', '15');
    fixture.detectChanges();

    await save();
    const request = context.http.expectOne(GEO_SETTINGS_URL);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual({
      enabled: true,
      trackRuns: false,
      requireMeterPhoto: true,
      minAccuracyMeters: 15,
    });
    const saved = { ...OFF, enabled: true, minAccuracyMeters: 15 };
    request.flush(saved);
    await settle();

    expect(reload).toHaveBeenCalled();
    expect(close).toHaveBeenCalledWith(saved);
  });

  it('al apagarlo solo envía el interruptor y conserva las opciones', async () => {
    await open({ ...OFF, enabled: true, trackRuns: true, minAccuracyMeters: 20 });
    toggle('Usar georreferenciación y rutas');

    await save();
    const request = context.http.expectOne(GEO_SETTINGS_URL);
    expect(request.request.body).toEqual({ enabled: false });
    request.flush({ ...OFF, trackRuns: true, minAccuracyMeters: 20 });
    await settle();
    expect(close).toHaveBeenCalled();
  });

  it('no guarda una precisión fuera de rango', async () => {
    await open({ ...OFF, enabled: true });
    type(element, 'input[formcontrolname="minAccuracyMeters"]', '0');
    fixture.detectChanges();

    await save();
    context.http.expectNone((request) => request.method === 'PUT');
    expect(close).not.toHaveBeenCalled();
  });

  it('explica cuando el rol no puede cambiar la configuración', async () => {
    await open();
    toggle('Usar georreferenciación y rutas');
    await save();
    context.http.expectOne(GEO_SETTINGS_URL).flush(null, { status: 403, statusText: 'Forbidden' });
    await settle();
    fixture.detectChanges();

    expect(textOf(element)).toContain('Solo el administrador del prestador');
    expect(close).not.toHaveBeenCalled();
  });
});
