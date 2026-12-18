const count = new Intl.NumberFormat('en-US');
/** 12345 as "12,345". */
export const fmtNumber = (v: number): string => count.format(v);
