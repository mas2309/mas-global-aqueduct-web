import { Component, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { LatLon } from '../geo-utils';
import { MAP_TILES, OPEN_STREET_MAP } from '../map-provider';
import { GeoMap, MapPoint } from './geo-map';

@Component({
  imports: [GeoMap],
  template: `
    <aq-geo-map
      [points]="points()"
      [selectedId]="selectedId()"
      [placing]="placing()"
      [draft]="draft()"
      (pointSelected)="selected.push($event)"
      (placed)="placed.push($event)"
    />
  `,
})
class Host {
  readonly points = signal<MapPoint[]>([]);
  readonly selectedId = signal<string | null>(null);
  readonly placing = signal(false);
  readonly draft = signal<LatLon | null>(null);
  readonly selected: string[] = [];
  readonly placed: LatLon[] = [];
}

const MARIA: MapPoint = {
  id: 'p1',
  latitude: 4.9295,
  longitude: -73.8323,
  color: '#2e7d32',
  label: '101 · María',
};

/** Espera a que Leaflet se cargue (import dinámico) y se dibuje. */
async function waitForMap(element: HTMLElement): Promise<void> {
  for (let attempt = 0; attempt < 50 && !element.querySelector('.leaflet-container'); attempt++) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    TestBed.tick();
  }
  TestBed.tick();
}

describe('GeoMap', () => {
  afterEach(() =>
    document.head.querySelectorAll('link[href$="leaflet.css"]').forEach((link) => link.remove()),
  );

  it('usa las teselas configuradas, carga su hoja de estilos una vez y dibuja los puntos', async () => {
    TestBed.configureTestingModule({
      providers: [{ provide: MAP_TILES, useValue: OPEN_STREET_MAP }],
    });
    const fixture = TestBed.createComponent(Host);
    const element: HTMLElement = fixture.nativeElement;
    fixture.componentInstance.points.set([
      MARIA,
      { id: 'p2', latitude: 4.931, longitude: -73.833, color: '#1565c0', label: '102 · Pedro' },
    ]);
    await waitForMap(element);

    expect(element.querySelector('.leaflet-container')).not.toBeNull();
    expect(document.head.querySelectorAll('link[href$="leaflet.css"]').length).toBe(1);
    expect(element.querySelector('.leaflet-control-attribution')?.textContent).toContain(
      'OpenStreetMap',
    );
    expect(element.querySelectorAll('path.leaflet-interactive').length).toBe(2);

    // La marca de edición aparece con una posición propuesta y se quita al cancelar
    fixture.componentInstance.placing.set(true);
    fixture.componentInstance.draft.set({ latitude: 4.93, longitude: -73.832 });
    TestBed.tick();
    expect(element.querySelector('.aq-geo-map__draft')).not.toBeNull();
    fixture.componentInstance.draft.set(null);
    TestBed.tick();
    expect(element.querySelector('.aq-geo-map__draft')).toBeNull();
  });

  it('un clic en el mapa ubica solo en modo edición, y un clic en un punto lo selecciona', async () => {
    TestBed.configureTestingModule({});
    const fixture = TestBed.createComponent(Host);
    const element: HTMLElement = fixture.nativeElement;
    const host = fixture.componentInstance;
    host.points.set([MARIA]);
    await waitForMap(element);
    const container = element.querySelector<HTMLElement>('.leaflet-container')!;
    const clickMap = () =>
      container.dispatchEvent(new MouseEvent('click', { bubbles: true, clientX: 5, clientY: 5 }));

    clickMap();
    expect(host.placed).toEqual([]);

    host.placing.set(true);
    TestBed.tick();
    clickMap();
    expect(host.placed.length).toBe(1);

    element
      .querySelector('path.leaflet-interactive')!
      .dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(host.selected).toEqual(['p1']);
  });
});
