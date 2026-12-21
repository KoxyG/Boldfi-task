import { fieldChanges } from './audit.service';

describe('fieldChanges', () => {
  it('keeps only fields whose value changes', () => {
    expect(fieldChanges({ a: 'x', b: 'y' }, { a: 'x', b: 'z' })).toEqual({ b: { old: 'y', new: 'z' } });
  });

  it('skips fields left out of the patch', () => {
    expect(fieldChanges({ a: 'x' }, { a: undefined })).toEqual({});
  });

  it('records a cleared value and a new value with null on the missing side', () => {
    expect(fieldChanges({ phone: '+234801', name: undefined }, { phone: null, name: 'N' })).toEqual({
      phone: { old: '+234801', new: null },
      name: { old: null, new: 'N' },
    });
  });

  it('compares dates by value', () => {
    expect(fieldChanges({ d: new Date('2026-01-01') }, { d: new Date('2026-01-01') })).toEqual({});
  });
});
