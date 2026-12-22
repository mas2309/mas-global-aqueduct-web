import { durationLabel, locationCorrections, RunDetail, RunVisit } from './route-runs.models';

function visit(propertyId: string, latitude: number, far: boolean): RunVisit {
  return {
    propertyId,
    order: 1,
    plannedSequence: 1,
    at: '2026-12-15T13:00:00Z',
    latitude,
    longitude: -73.83,
    metersFromLocation: far ? 170 : 5,
    far,
    outOfOrder: false,
  };
}

function run(...visits: RunVisit[]): RunDetail {
  return { visits } as RunDetail;
}

describe('locationCorrections', () => {
  it('suggests moving a point read far away twice in the same place', () => {
    const corrections = locationCorrections([
      run(visit('a', 4.9335, true), visit('b', 4.93, false)),
      run(visit('a', 4.93352, true)),
    ]);

    expect(corrections).toHaveLength(1);
    expect(corrections[0].propertyId).toBe('a');
    expect(corrections[0].runs).toBe(2);
    expect(corrections[0].meters).toBe(170);
    expect(corrections[0].suggested.latitude).toBeCloseTo(4.93351, 5);
  });

  it('does not suggest after a single far reading or when they were taken in different places', () => {
    expect(locationCorrections([run(visit('a', 4.9335, true))])).toEqual([]);
    expect(
      locationCorrections([run(visit('a', 4.9335, true)), run(visit('a', 4.94, true))]),
    ).toEqual([]);
  });
});

describe('durationLabel', () => {
  it('uses minutes under an hour and hours with minutes after', () => {
    expect(durationLabel(40)).toBe('40 min');
    expect(durationLabel(60)).toBe('1 h');
    expect(durationLabel(85)).toBe('1 h 25 min');
  });
});
