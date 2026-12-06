const {
  parseLocation,
  sortLocationNames,
} = require('../../../src/services/inventoryCount/locationSort');

describe('parseLocation', () => {
  it('parses the dominant Bank+Unit+Column+Row form', () => {
    expect(parseLocation('D1I4')).toEqual({
      raw: 'D1I4',
      bank: 'D',
      unit: 1,
      column: 'I',
      row: 4,
      floor: false,
      parsed: true,
    });
  });

  it('parses a two-digit row', () => {
    expect(parseLocation('D1I12')).toMatchObject({ bank: 'D', unit: 1, column: 'I', row: 12 });
  });

  it('parses a floor position as a floor marker with no column', () => {
    expect(parseLocation('A2FLR')).toMatchObject({
      bank: 'A',
      unit: 2,
      column: null,
      row: null,
      floor: true,
      parsed: true,
    });
  });

  it('parses a bank-and-unit location with no column or row', () => {
    expect(parseLocation('E2')).toMatchObject({
      bank: 'E',
      unit: 2,
      column: null,
      row: null,
      parsed: true,
    });
  });

  it('parses a bank-only location', () => {
    expect(parseLocation('D')).toMatchObject({
      bank: 'D',
      unit: null,
      column: null,
      row: null,
      parsed: true,
    });
  });

  it('marks free-text locations as unparsed rather than throwing', () => {
    expect(parseLocation('Silk Screen')).toMatchObject({
      raw: 'Silk Screen',
      bank: null,
      parsed: false,
    });
  });

  it('treats a missing location as unparsed', () => {
    expect(parseLocation(null)).toMatchObject({ parsed: false, raw: '' });
  });
});

describe('sortLocationNames (walk order)', () => {
  it('orders banks alphabetically', () => {
    expect(sortLocationNames(['D1A1', 'A1A1', 'B1A1'])).toEqual(['A1A1', 'B1A1', 'D1A1']);
  });

  it('orders units numerically within a bank', () => {
    expect(sortLocationNames(['D3A1', 'D1A1', 'D2A1'])).toEqual(['D1A1', 'D2A1', 'D3A1']);
  });

  it('orders columns alphabetically within a unit', () => {
    expect(sortLocationNames(['D1C1', 'D1A1', 'D1B1'])).toEqual(['D1A1', 'D1B1', 'D1C1']);
  });

  it('orders rows numerically, not as strings', () => {
    expect(sortLocationNames(['D1A10', 'D1A2', 'D1A1'])).toEqual(['D1A1', 'D1A2', 'D1A10']);
  });

  it('puts a whole-unit location before the positions inside that unit', () => {
    expect(sortLocationNames(['D1A1', 'D1'])).toEqual(['D1', 'D1A1']);
  });

  it('puts the floor of a unit after the shelf positions in that unit', () => {
    expect(sortLocationNames(['D1FLR', 'D1A1', 'D1Z9'])).toEqual(['D1A1', 'D1Z9', 'D1FLR']);
  });

  it('keeps a bank-only location ahead of its units', () => {
    expect(sortLocationNames(['D1A1', 'D'])).toEqual(['D', 'D1A1']);
  });

  it('sends unparsed free-text locations to the end, alphabetically', () => {
    expect(sortLocationNames(['Vidmar', 'D1A1', 'Silk Screen'])).toEqual([
      'D1A1',
      'Silk Screen',
      'Vidmar',
    ]);
  });

  it('does not mutate the input array', () => {
    const input = ['D1B1', 'D1A1'];
    sortLocationNames(input);
    expect(input).toEqual(['D1B1', 'D1A1']);
  });
});
