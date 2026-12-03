import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  provideRouter,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { access, authResponse, MemoryStorage, user } from '../../../testing/fixtures';
import {
  authGuard,
  collectGuard,
  guestGuard,
  organizationAdminGuard,
  organizationGuard,
  passwordChangedGuard,
  platformAdminGuard,
  rollCallGuard,
} from './guards';
import { REFRESH_TOKEN_STORAGE, SessionStore } from './session-store';

describe('guards', () => {
  let store: SessionStore;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: REFRESH_TOKEN_STORAGE, useValue: new MemoryStorage() },
      ],
    });
    store = TestBed.inject(SessionStore);
  });

  function run(guard: CanActivateFn, url = '/inicio'): boolean | string {
    const result = TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    );
    return result instanceof UrlTree ? result.toString() : (result as boolean);
  }

  it('authGuard envía al login recordando la página pedida', () => {
    expect(run(authGuard, '/prestadores')).toBe('/ingresar?volver=%2Fprestadores');
    store.start(authResponse());
    expect(run(authGuard)).toBe(true);
  });

  it('guestGuard saca del login a quien ya inició sesión', () => {
    expect(run(guestGuard)).toBe(true);
    store.start(authResponse());
    expect(run(guestGuard)).toBe('/inicio');
  });

  it('passwordChangedGuard obliga a cambiar una contraseña temporal', () => {
    store.start(authResponse({ user: user({ mustChangePassword: true }) }));
    expect(run(passwordChangedGuard)).toBe('/cambiar-clave');
    store.start(authResponse());
    expect(run(passwordChangedGuard)).toBe(true);
  });

  it('organizationGuard exige un prestador seleccionado', () => {
    store.start(authResponse({ organization: null }));
    expect(run(organizationGuard)).toBe('/seleccionar-prestador');
    store.start(authResponse({ organization: null, user: user({ platformAdmin: true }) }));
    expect(run(organizationGuard)).toBe('/prestadores');
    store.start(authResponse());
    expect(run(organizationGuard)).toBe(true);
  });

  it('organizationAdminGuard exige administrar el prestador seleccionado', () => {
    store.start(authResponse());
    expect(run(organizationAdminGuard)).toBe('/inicio');
    store.start(authResponse({ organization: null, user: user({ platformAdmin: true }) }));
    expect(run(organizationAdminGuard)).toBe('/inicio');
    store.start(authResponse({ organization: access({ role: 'ORG_ADMIN' }) }));
    expect(run(organizationAdminGuard)).toBe(true);
  });

  it('rollCallGuard deja entrar a Reuniones solo al administrador y al punto de recaudo', () => {
    store.start(authResponse({ organization: null }));
    expect(run(rollCallGuard)).toBe('/seleccionar-prestador');
    store.start(authResponse({ organization: access({ role: 'ORG_ADMIN' }) }));
    expect(run(rollCallGuard)).toBe(true);
    store.start(authResponse({ organization: access({ role: 'COLLECTOR' }) }));
    expect(run(rollCallGuard)).toBe(true);
    for (const role of ['OPERATOR', 'TECHNICIAN', 'VIEWER'] as const) {
      store.start(authResponse({ organization: access({ role }) }));
      expect(run(rollCallGuard)).toBe('/inicio');
    }
  });

  it('el recaudador solo trabaja en Recaudo', () => {
    store.start(authResponse({ organization: access({ role: 'COLLECTOR' }) }));
    expect(run(organizationGuard)).toBe('/recaudo');
    expect(run(collectGuard)).toBe(true);
    expect(store.canOperateOrganization()).toBe(false);

    store.start(authResponse());
    expect(run(collectGuard)).toBe(true);
    store.start(authResponse({ organization: access({ role: 'VIEWER' }) }));
    expect(run(collectGuard)).toBe('/inicio');
  });

  it('platformAdminGuard solo deja pasar al administrador de plataforma', () => {
    store.start(authResponse());
    expect(run(platformAdminGuard)).toBe('/inicio');
    store.start(authResponse({ user: user({ platformAdmin: true }) }));
    expect(run(platformAdminGuard)).toBe(true);
  });
});
