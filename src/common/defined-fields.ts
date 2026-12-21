/** Drops keys whose value is undefined (fields left out of a PATCH body). */
export const definedFields = (o: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
