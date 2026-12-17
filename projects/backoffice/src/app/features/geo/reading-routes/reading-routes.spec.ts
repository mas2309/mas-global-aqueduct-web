import { ComponentFixture, TestBed } from '@angular/core/testing';
import { access, authResponse } from '../../../../testing/fixtures';
import { PageTestContext, settle, setUpPage, textOf, type } from '../../../../testing/setup';
import { OrganizationRole } from '../../../core/auth/auth.models';
import { Notifier } from '../../../core/ui/notifier';
import { ServicePoint } from '../geo.models';
import { ReadingRoutes } from './reading-routes';
import { BookResponse, READING_ROUTES_URL, ReadingRoute } from './reading-routes.models';

const ROUTES: ReadingRoute[] = [
  {
    id: 'r1',
    name: 'R01 Centro',
    startLatitude: 4.93,
    startLongitude: -73.83,
    stops: 4,
    located: 3,
  },
  {
    id: 'r2',
    name: 'R02 Veredas',
    startLatitude: null,
    startLongitude: null,
    stops: 0,
    located: 0,
  },
];

const BOOK: BookResponse = {
  key: 'LEGACY_CODE',
  rows: 3,
  routes: [
    { name: 'R01 Centro', stops: 2, created: false },
    { name: 'R03 Norte', stops: 1, created: true },
  ],
  problems: [],
  saved: false,
};

describe('ReadingRoutes', () => {
  let context: PageTestContext;
  let fixture: ComponentFixture<ReadingRoutes>;
  let element: HTMLElement;
  let notifier: {
    success: ReturnType<typeof vi.fn>;
    error: ReturnType<typeof vi.fn>;
    apiError: ReturnType<typeof vi.fn>;
  };

  afterEach(() => context.http.verify());

  async function open(role: OrganizationRole = 'OPERATOR', unrouted = 2): Promise<void> {
    notifier = { success: vi.fn(), error: vi.fn(), apiError: vi.fn() };
    context = setUpPage({
      session: authResponse({ organization: access({ role }) }),
      providers: [{ provide: Notifier, useValue: notifier }],
    });
    fixture = TestBed.createComponent(ReadingRoutes);
    element = fixture.nativeElement;
    await settle();
    context.http.expectOne(READING_ROUTES_URL).flush(ROUTES);
    context.http
      .expectOne(`${READING_ROUTES_URL}/unrouted`)
      .flush(
        Array.from(
          { length: unrouted },
          (_, index) => ({ propertyId: `u${index}` }) as ServicePoint,
        ),
      );
    await settle();
  }

  function button(text: string): HTMLButtonElement {
    const found = [...element.querySelectorAll<HTMLButtonElement>('button')].find((candidate) =>
      textOf(candidate).includes(text),
    );
    if (!found) {
      throw new Error(`Button not found: ${text}`);
    }
    return found;
  }

  function chooseBook(): void {
    const input = element.querySelector<HTMLInputElement>('input[type="file"]')!;
    const file = new File(['ruta;codigo_anterior\nR01 Centro;GUA-1\n'], 'libro.csv', {
      type: 'text/csv',
    });
    Object.defineProperty(input, 'files', { value: [file], configurable: true });
    input.dispatchEvent(new Event('change'));
  }

  it('lista las rutas con su avance de ubicación y avisa los puntos sin ruta', async () => {
    await open();
    const text = textOf(element);

    expect(text).toContain('2 rutas · 4 puntos con ruta · 2 sin ruta');
    expect(text).toContain('2 puntos no están en ninguna ruta');
    const rows = [...element.querySelectorAll('tbody tr')].map((row) => textOf(row as HTMLElement));
    expect(rows[0]).toContain('R01 Centro');
    expect(rows[0]).toContain('3 (75 %)');
    expect(rows[0]).toContain('Fijado');
    expect(rows[1]).toContain('Primer punto');
    expect(element.querySelector('tbody a')?.getAttribute('href')).toBe('/rutas/r1');
  });

  it('crea una ruta y abre su detalle; un nombre repetido se explica', async () => {
    await open();

    type(element, 'input[placeholder^="R04"]', 'R04 Tominé');
    await settle();
    button('Crear').click();
    const request = context.http.expectOne({ method: 'POST', url: READING_ROUTES_URL });
    expect(request.request.body).toEqual({
      name: 'R04 Tominé',
      startLatitude: null,
      startLongitude: null,
    });
    request.flush({ ...ROUTES[1], id: 'r4', name: 'R04 Tominé' });
    await settle();
    expect(context.router.navigate).toHaveBeenCalledWith(['/rutas', 'r4']);

    type(element, 'input[placeholder^="R04"]', 'R01 centro');
    await settle();
    button('Crear').click();
    const conflict = context.http.expectOne({ method: 'POST', url: READING_ROUTES_URL });
    conflict.flush(null, { status: 409, statusText: 'Conflict' });
    await settle();
    expect(notifier.apiError.mock.calls[0][1][409]).toBe('Ya hay una ruta llamada R01 centro.');
  });

  it('revisa el libro de ruta antes de cargarlo y después recarga las rutas', async () => {
    await open();

    chooseBook();
    const review = context.http.expectOne(`${READING_ROUTES_URL}/import`);
    expect((review.request.body as FormData).get('validateOnly')).toBe('true');
    review.flush(BOOK);
    await settle();
    const text = textOf(element);
    expect(text).toContain('libro.csv: 3 filas, cada predio encontrado por su código anterior');
    expect(text).toContain('R03 Norte: 1 puntos nueva');

    button('Cargar 2 rutas').click();
    const load = context.http.expectOne(`${READING_ROUTES_URL}/import`);
    expect((load.request.body as FormData).get('validateOnly')).toBe('false');
    load.flush({ ...BOOK, saved: true });
    await settle();
    expect(notifier.success).toHaveBeenCalledWith('Libro de ruta cargado: 2 rutas, 3 puntos');
    context.http.expectOne(READING_ROUTES_URL).flush(ROUTES);
    context.http.expectOne(`${READING_ROUTES_URL}/unrouted`).flush([]);
    await settle();
    expect(textOf(element)).not.toContain('libro.csv');
  });

  it('con errores en el libro no deja cargar y dice qué línea corregir', async () => {
    await open();

    chooseBook();
    context.http.expectOne(`${READING_ROUTES_URL}/import`).flush({
      ...BOOK,
      problems: [{ line: 4, key: 'GUA-9999', message: 'No hay un predio activo con ese dato' }],
    });
    await settle();

    expect(textOf(element)).toContain('1 filas por corregir');
    expect(textOf(element)).toContain('Línea 4 (GUA-9999) : No hay un predio activo con ese dato');
    expect(button('Cargar 2 rutas').disabled).toBe(true);
  });

  it('quien solo consulta ve las rutas pero no las cambia', async () => {
    await open('VIEWER', 0);
    expect(textOf(element)).toContain('R01 Centro');
    expect(textOf(element)).not.toContain('Nueva ruta');
    expect(textOf(element)).not.toContain('Cargar libro de ruta');
    expect(textOf(element)).not.toContain('no están en ninguna ruta');
  });
});
