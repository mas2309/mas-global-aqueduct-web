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
export interface MapPoint {
  id: string;
  latitude: number;
  longitude: number;
  color: string;
  /** Texto al pasar el puntero. */
  label: string;
}

/** Centro de Colombia, para cuando aún no hay puntos ubicados. */
const COLOMBIA_CENTER: Leaflet.LatLngTuple = [4.6, -74.1];
const COUNTRY_ZOOM = 6;
const POINT_ZOOM = 18;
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
    <div #container class="aq-geo-map" [class.aq-geo-map--placing]="placing()"></div>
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

  readonly pointSelected = output<string>();
  readonly placed = output<LatLon>();

  protected readonly failed = signal(false);
  private readonly ready = signal(false);

  private leaflet?: typeof Leaflet;
  private map?: Leaflet.Map;
  private layer?: Leaflet.LayerGroup;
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
      this.leaflet = await import('leaflet');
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
