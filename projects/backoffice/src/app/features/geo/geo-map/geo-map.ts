import { DOCUMENT } from '@angular/common';
import {
  afterNextRender,
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  ElementRef,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
  ViewEncapsulation,
} from '@angular/core';
import type * as Leaflet from 'leaflet';
import { LatLon } from '../geo-utils';
import { MAP_TILES } from '../map-provider';

/** Un punto en el mapa; el color lo decide la pantalla (por fuente, precisión…). */
/** Color del camino recorrido; la leyenda de los recorridos usa el mismo. */
export const TRACK_COLOR = '#d84315';

export interface MapPoint {
  id: string;
  latitude: number;
  longitude: number;
  color: string;
  /** Texto al pasar el puntero. */
  label: string;
  /** Texto corto dentro de la marca, p. ej. su número en la ruta. */
  tag?: string;
}

/** Un rectángulo del mapa, en grados. */
export interface MapArea {
  south: number;
  west: number;
  north: number;
  east: number;
}

export function isInArea(point: LatLon, area: MapArea): boolean {
  return (
    point.latitude >= area.south &&
    point.latitude <= area.north &&
    point.longitude >= area.west &&
    point.longitude <= area.east
  );
}

/** Centro de Colombia, para cuando aún no hay puntos ubicados. */
const COLOMBIA_CENTER: Leaflet.LatLngTuple = [4.6, -74.1];
const COUNTRY_ZOOM = 6;
const POINT_ZOOM = 18;

/**
 * Leaflet es CommonJS: en el build de producción el import dinámico solo trae `default`, mientras que en desarrollo y
 * en las pruebas trae las funciones sueltas. Se acepta cualquiera de las dos formas.
 */
export function leafletFrom(
  imported: typeof Leaflet & { default?: typeof Leaflet },
): typeof Leaflet {
  return imported.default ?? imported;
}

/** Hoja de estilos de Leaflet: paquete aparte (angular.json) que solo se descarga al abrir un mapa. */
const LEAFLET_CSS = 'leaflet.css';

/**
 * Mapa con los puntos de servicio. Es lo único que conoce la librería de mapas (Leaflet) y el proveedor de teselas:
 * cambiar de proveedor no toca las pantallas. Con [placing] activo, un clic en el mapa o arrastrar la marca de
 * edición emite la nueva posición en (placed).
 */
@Component({
  selector: 'aq-geo-map',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // Leaflet crea su propio DOM: los estilos de la marca de edición no pueden ir encapsulados
  encapsulation: ViewEncapsulation.None,
  template: `
    <div
      #container
      class="aq-geo-map"
      [class.aq-geo-map--placing]="placing() || selectingArea()"
    ></div>
    @if (failed()) {
      <p class="aq-geo-map__error" role="alert">No se pudo cargar el mapa. Revisa la conexión.</p>
    }
  `,
  styles: `
    aq-geo-map {
      display: block;
      position: relative;
    }
    .aq-geo-map {
      height: 100%;
      min-height: 420px;
      border-radius: 8px;
    }
    .aq-geo-map--placing {
      cursor: crosshair;
    }
    .aq-geo-map__tag {
      display: grid;
      place-items: center;
      border-radius: 50%;
      border: 2px solid #fff;
      color: #fff;
      font: 600 11px/1 sans-serif;
      box-shadow: 0 0 0 1px rgb(0 0 0 / 35%);
    }
    .aq-geo-map__tag--selected {
      border-color: #000;
      box-shadow: 0 0 0 2px #fff;
    }
    .aq-geo-map__error {
      position: absolute;
      inset: 0;
      margin: 0;
      display: grid;
      place-items: center;
      background: var(--mat-sys-surface-container);
    }
    .aq-geo-map__draft {
      width: 22px !important;
      height: 22px !important;
      margin: -11px 0 0 -11px !important;
      border-radius: 50%;
      border: 3px solid #fff;
      background: #d32f2f;
      box-shadow: 0 0 0 2px #d32f2f;
    }
  `,
})
export class GeoMap {
  private readonly tiles = inject(MAP_TILES);
  private readonly document = inject(DOCUMENT);
  private readonly container = viewChild.required<ElementRef<HTMLElement>>('container');

  readonly points = input<MapPoint[]>([]);
  readonly selectedId = input<string | null>(null);
  /** Permite ubicar con un clic o arrastrando la marca de edición. */
  readonly placing = input(false);
  /** Posición propuesta que aún no se guarda: se ve como una marca roja arrastrable. */
  readonly draft = input<LatLon | null>(null);
  /** Recorrido a dibujar como una línea, en orden. */
  readonly path = input<LatLon[]>([]);
  /** Un camino recorrido de verdad (el registrado por la app), en línea continua sobre el de [path]. */
  readonly track = input<LatLon[]>([]);
  /** Arrastrar sobre el mapa dibuja un rectángulo y emite el área en (areaSelected), en vez de mover el mapa. */
  readonly selectingArea = input(false);

  readonly pointSelected = output<string>();
  readonly placed = output<LatLon>();
  readonly areaSelected = output<MapArea>();

  protected readonly failed = signal(false);
  private readonly ready = signal(false);

  private leaflet?: typeof Leaflet;
  private map?: Leaflet.Map;
  private layer?: Leaflet.LayerGroup;
  private pathLine?: Leaflet.Polyline;
  private trackLine?: Leaflet.Polyline;
  private areaStart?: Leaflet.LatLng;
  private areaBox?: Leaflet.Rectangle;
  private draftMarker?: Leaflet.Marker;
  private fitted = false;

  constructor() {
    afterNextRender(() => void this.load());
    inject(DestroyRef).onDestroy(() => this.map?.remove());
    effect(() => {
      if (this.ready()) {
        this.drawPoints(this.points(), this.selectedId());
      }
    });
    effect(() => {
      if (this.ready()) {
        this.drawDraft(this.draft());
      }
    });
    effect(() => {
      if (this.ready()) {
        this.drawPath(this.path());
      }
    });
    effect(() => {
      if (this.ready()) {
        this.drawTrack(this.track());
      }
    });
    effect(() => {
      if (this.ready()) {
        this.toggleAreaSelection(this.selectingArea());
      }
    });
    effect(() => {
      const id = this.selectedId();
      if (this.ready() && id) {
        // Solo al elegir otro punto: filtrar la lista no mueve el mapa
        untracked(() => this.focus(id));
      }
    });
  }

  private async load(): Promise<void> {
    try {
      this.ensureStylesheet();
      this.leaflet = leafletFrom(await import('leaflet'));
      const L = this.leaflet;
      this.map = L.map(this.container().nativeElement, { zoomControl: true }).setView(
        COLOMBIA_CENTER,
        COUNTRY_ZOOM,
      );
      L.tileLayer(this.tiles.url, {
        attribution: this.tiles.attribution,
        maxZoom: this.tiles.maxZoom,
      }).addTo(this.map);
      this.layer = L.layerGroup().addTo(this.map);
      this.map.on('click', (event: Leaflet.LeafletMouseEvent) => {
        if (this.placing()) {
          this.placed.emit({ latitude: event.latlng.lat, longitude: event.latlng.lng });
        }
      });
      this.map.on('mousedown', (event: Leaflet.LeafletMouseEvent) => this.startArea(event));
      this.map.on('mousemove', (event: Leaflet.LeafletMouseEvent) => this.growArea(event));
      this.map.on('mouseup', () => this.finishArea());
      this.ready.set(true);
    } catch {
      this.failed.set(true);
    }
  }

  private ensureStylesheet(): void {
    if (this.document.querySelector(`link[href$="${LEAFLET_CSS}"]`)) {
      return;
    }
    const link = this.document.createElement('link');
    link.rel = 'stylesheet';
    link.href = LEAFLET_CSS;
    this.document.head.appendChild(link);
  }

  private drawPoints(points: MapPoint[], selectedId: string | null): void {
    const L = this.leaflet;
    if (!L || !this.layer || !this.map) {
      return;
    }
    this.layer.clearLayers();
    for (const point of points) {
      const selected = point.id === selectedId;
      if (point.tag !== undefined) {
        this.drawTagged(L, point, selected);
        continue;
      }
      L.circleMarker([point.latitude, point.longitude], {
        radius: selected ? 10 : 6,
        color: selected ? '#000' : '#fff',
        weight: selected ? 3 : 1,
        fillColor: point.color,
        fillOpacity: 0.9,
      })
        .bindTooltip(point.label)
        .on('click', () => this.pointSelected.emit(point.id))
        .addTo(this.layer);
    }
    // La primera vez, encuadra todos los puntos ubicados
    if (!this.fitted && points.length > 0) {
      this.fitted = true;
      this.map.fitBounds(L.latLngBounds(points.map((point) => [point.latitude, point.longitude])), {
        padding: [24, 24],
        maxZoom: 17,
      });
    }
  }

  /** Marca con texto (el número en la ruta). Más pesada que un círculo: solo para rutas, no para miles de puntos. */
  private drawTagged(L: typeof Leaflet, point: MapPoint, selected: boolean): void {
    const size = selected ? 26 : 20 + Math.max(0, (point.tag ?? '').length - 2) * 4;
    const html = this.document.createElement('span');
    html.textContent = point.tag ?? '';
    L.marker([point.latitude, point.longitude], {
      icon: L.divIcon({
        className: 'aq-geo-map__tag' + (selected ? ' aq-geo-map__tag--selected' : ''),
        html,
        iconSize: [size, size],
      }),
      zIndexOffset: selected ? 1000 : 0,
    })
      .bindTooltip(point.label)
      .on('click', () => this.pointSelected.emit(point.id))
      .addTo(this.layer!)
      .getElement()
      ?.style.setProperty('background', point.color);
  }

  private drawPath(path: LatLon[]): void {
    const L = this.leaflet;
    if (!L || !this.map) {
      return;
    }
    this.pathLine?.remove();
    this.pathLine = undefined;
    if (path.length > 1) {
      this.pathLine = L.polyline(
        path.map((point) => [point.latitude, point.longitude] as Leaflet.LatLngTuple),
        { color: '#37474f', weight: 2, opacity: 0.7, dashArray: '4 6', interactive: false },
      ).addTo(this.map);
      this.pathLine.bringToBack();
    }
  }

  private drawTrack(track: LatLon[]): void {
    const L = this.leaflet;
    if (!L || !this.map) {
      return;
    }
    this.trackLine?.remove();
    this.trackLine = undefined;
    if (track.length > 1) {
      this.trackLine = L.polyline(
        track.map((point) => [point.latitude, point.longitude] as Leaflet.LatLngTuple),
        { color: TRACK_COLOR, weight: 3, opacity: 0.8, interactive: false },
      ).addTo(this.map);
    }
  }

  private toggleAreaSelection(selecting: boolean): void {
    if (selecting) {
      this.map?.dragging.disable();
    } else {
      this.map?.dragging.enable();
      this.areaBox?.remove();
      this.areaBox = undefined;
      this.areaStart = undefined;
    }
  }

  private startArea(event: Leaflet.LeafletMouseEvent): void {
    if (this.selectingArea()) {
      this.areaStart = event.latlng;
    }
  }

  private growArea(event: Leaflet.LeafletMouseEvent): void {
    const L = this.leaflet;
    if (!L || !this.map || !this.areaStart) {
      return;
    }
    const bounds = L.latLngBounds(this.areaStart, event.latlng);
    if (this.areaBox) {
      this.areaBox.setBounds(bounds);
    } else {
      this.areaBox = L.rectangle(bounds, { color: '#1565c0', weight: 2, fillOpacity: 0.1 }).addTo(
        this.map,
      );
    }
  }

  private finishArea(): void {
    const box = this.areaBox;
    this.areaStart = undefined;
    this.areaBox = undefined;
    if (!box) {
      return;
    }
    const bounds = box.getBounds();
    box.remove();
    this.areaSelected.emit({
      south: bounds.getSouth(),
      west: bounds.getWest(),
      north: bounds.getNorth(),
      east: bounds.getEast(),
    });
  }

  private drawDraft(draft: LatLon | null): void {
    const L = this.leaflet;
    if (!L || !this.map) {
      return;
    }
    if (!draft) {
      this.draftMarker?.remove();
      this.draftMarker = undefined;
      return;
    }
    const position: Leaflet.LatLngTuple = [draft.latitude, draft.longitude];
    if (this.draftMarker) {
      this.draftMarker.setLatLng(position);
      return;
    }
    this.draftMarker = L.marker(position, {
      draggable: true,
      autoPan: true,
      icon: L.divIcon({ className: 'aq-geo-map__draft' }),
      title: 'Nueva ubicación: arrástrala para ajustarla',
    })
      .on('dragend', (event: Leaflet.DragEndEvent) => {
        const latLng = (event.target as Leaflet.Marker).getLatLng();
        this.placed.emit({ latitude: latLng.lat, longitude: latLng.lng });
      })
      .addTo(this.map);
  }

  private focus(id: string): void {
    const point = this.points().find((candidate) => candidate.id === id);
    if (point && this.map) {
      this.map.setView(
        [point.latitude, point.longitude],
        Math.max(this.map.getZoom(), POINT_ZOOM - 1),
      );
    }
  }
}
