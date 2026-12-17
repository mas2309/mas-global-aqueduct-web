import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, RouterStateSnapshot, UrlTree } from '@angular/router';
import { firstValueFrom, isObservable, Observable } from 'rxjs';
import { access, authResponse, user } from '../../../testing/fixtures';
import { PageTestContext, setUpPage } from '../../../testing/setup';
import { geoGuard } from './geo-guard';
import { GEO_SETTINGS_URL } from './geo.models';

describe('geoGuard', () => {
  let context: PageTestContext;

  afterEach(() => context.http.verify());

  function run(): unknown {
    return TestBed.runInInjectionContext(() =>
      geoGuard({} as ActivatedRouteSnapshot, { url: '/mapa' } as RouterStateSnapshot),
    );
  }

  async function resolve(enabled: boolean | 'error'): Promise<boolean | string> {
    const result = run();
    expect(isObservable(result)).toBe(true);
    const value = firstValueFrom(result as Observable<boolean | UrlTree>);
    const request = context.http.expectOne(GEO_SETTINGS_URL);
    if (enabled === 'error') {
      request.flush(null, { status: 500, statusText: 'Server Error' });
    } else {
      request.flush({ enabled, trackRuns: false, requireMeterPhoto: true, minAccuracyMeters: 10 });
    }
    const outcome = await value;
    return outcome instanceof UrlTree ? outcome.toString() : outcome;
  }

  it('deja entrar si el prestador tiene el módulo activo', async () => {
    context = setUpPage({ session: authResponse({ organization: access() }) });
    expect(await resolve(true)).toBe(true);
  });

  it('manda al inicio si el módulo está apagado o no se puede consultar', async () => {
    context = setUpPage({ session: authResponse({ organization: access() }) });
    expect(await resolve(false)).toBe('/inicio');
    expect(await resolve('error')).toBe('/inicio');
  });

  it('pide elegir prestador antes de consultar', () => {
    context = setUpPage({ session: authResponse({ organization: null }) });
    expect((run() as UrlTree).toString()).toBe('/seleccionar-prestador');

    context.store.start(authResponse({ organization: null, user: user({ platformAdmin: true }) }));
    expect((run() as UrlTree).toString()).toBe('/prestadores');
  });
});
