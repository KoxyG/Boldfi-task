/** §6: upper-case, then drop whitespace and the separators - _ / . #  ("inv-001" and "INV 001" → "INV001"). */
export const normalizeInvoiceNumber = (value: string): string => value.toUpperCase().replace(/[\s\-_/.#]/g, '');
