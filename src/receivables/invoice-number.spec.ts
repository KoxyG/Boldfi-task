import { normalizeInvoiceNumber } from './invoice-number';

describe('normalizeInvoiceNumber', () => {
  it.each([
    ['inv-001', 'INV001'],
    ['INV 001', 'INV001'],
    ['a_b/c.d#e', 'ABCDE'],
    ['  x\t-1 ', 'X1'],
  ])('%s → %s', (input, expected) => {
    expect(normalizeInvoiceNumber(input)).toBe(expected);
  });

  it('keeps other characters', () => {
    expect(normalizeInvoiceNumber('inv:001')).toBe('INV:001');
  });
});
