import { TestBed } from '@angular/core/testing';
import { access, authResponse } from '../../../testing/fixtures';
import { PageTestContext, settle, setUpPage } from '../../../testing/setup';
import { GeoStatus } from './geo-status';
import { GEO_SETTINGS_URL, GeoSettings } from './geo.models';

const SETTINGS: GeoSettings = {
  enabled: true,
  trackRuns: false,
  requireMeterPhoto: true,
  minAccuracyMeters: 10,
};

describe('GeoStatus', () => {
  let context: PageTestContext;
  let status: GeoStatus;

  afterEach(() => context.http.verify());

  async function start(): Promise<void> {
    context = setUpPage({ session: authResponse({ organization: access() }) });
    status = TestBed.inject(GeoStatus);
    status.enabled();
    await settle();
  }

  it('muestra el módulo solo si el prestador lo activó', async () => {
    await start();
    expect(status.enabled()).toBe(false);
    context.http.expectOne(GEO_SETTINGS_URL).flush(SETTINGS);
    await settle();
    expect(status.enabled()).toBe(true);
  });

  it('lo oculta si viene apagado o si la configuración no se puede leer', async () => {
    await start();
    context.http.expectOne(GEO_SETTINGS_URL).flush({ ...SETTINGS, enabled: false });
    await settle();
    expect(status.enabled()).toBe(false);

    status.reload();
    await settle();
    context.http
      .expectOne(GEO_SETTINGS_URL)
      .flush(null, { status: 500, statusText: 'Server Error' });
    await settle();
    expect(status.enabled()).toBe(false);
  });

  it('no consulta nada sin prestador seleccionado', async () => {
    context = setUpPage({ session: authResponse({ organization: null }) });
    status = TestBed.inject(GeoStatus);
    expect(status.enabled()).toBe(false);
    await settle();
    context.http.expectNone(GEO_SETTINGS_URL);
  });
});
