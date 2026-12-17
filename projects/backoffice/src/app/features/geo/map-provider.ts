import { InjectionToken } from '@angular/core';

/**
 * De dónde salen las teselas del mapa base (KAN-42). Hoy OpenStreetMap, sin costo. Para cambiar de proveedor se
 * reemplaza este valor y, si el proveedor no permite usar sus teselas con Leaflet (Google), la implementación de
 * `GeoMap`: las pantallas solo conocen ese componente.
 */
export interface MapTiles {
  url: string;
  attribution: string;
  maxZoom: number;
}

/**
 * Teselas públicas de OpenStreetMap. Su política de uso pide atribución visible y tráfico moderado (sin descargas
 * masivas para usar sin conexión): sirve para la oficina; si el uso crece se cambia por un proveedor de pago.
 */
export const OPEN_STREET_MAP: MapTiles = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  maxZoom: 19,
};

export const MAP_TILES = new InjectionToken<MapTiles>('MAP_TILES', {
  providedIn: 'root',
  factory: () => OPEN_STREET_MAP,
});
