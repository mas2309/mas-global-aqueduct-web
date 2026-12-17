import {
  distanceLabel,
  isInColombia,
  metersBetween,
  parseCoordinate,
  roundCoordinate,
} from './geo-utils';

describe('geo-utils', () => {
  const plaza = { latitude: 4.9295, longitude: -73.8323 };

  it('mide la distancia en línea recta', () => {
    expect(metersBetween(plaza, plaza)).toBe(0);
    // 0,001° de latitud son unos 111 m
    expect(metersBetween(plaza, { latitude: 4.9305, longitude: -73.8323 })).toBeCloseTo(111.2, 0);
  });

  it('reconoce los puntos de Colombia, incluida San Andrés', () => {
    expect(isInColombia(plaza)).toBe(true);
    expect(isInColombia({ latitude: 12.5847, longitude: -81.7006 })).toBe(true);
    // Latitud y longitud invertidas
    expect(isInColombia({ latitude: -73.8323, longitude: 4.9295 })).toBe(false);
  });

  it('lee coordenadas con coma o punto decimal', () => {
    expect(parseCoordinate('4,9295')).toBe(4.9295);
    expect(parseCoordinate(' -73.8323 ')).toBe(-73.8323);
    expect(parseCoordinate('')).toBeNull();
    expect(parseCoordinate('4°55')).toBeNull();
    expect(parseCoordinate(null)).toBeNull();
  });

  it('redondea a seis decimales', () => {
    expect(roundCoordinate(4.92951234)).toBe(4.929512);
  });

  it('muestra metros o kilómetros', () => {
    expect(distanceLabel(45.4)).toBe('45 m');
    expect(distanceLabel(1234)).toBe('1,2 km');
  });
});
