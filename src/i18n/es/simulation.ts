/**
 * Spanish for the Simulation tools panels only (development and simulation builds).
 * Kept apart so a real build never contains these words: es.ts adds this list only when
 * SIMULATION_BUILD is true, and scripts/check-build.mjs refuses simulation text in a real build.
 */
export const ES_SIMULATION: Readonly<Record<string, string>> = {
  'Simulation tools': 'Herramientas de simulación',
  'Make Meta report a failed payment': 'Hacer que Meta informe de un pago fallido',
  'Make the spending limit nearly reached': 'Hacer que el límite de gasto esté casi alcanzado',
  'Payments fine': 'Pagos correctos',
  'API before PR 84': 'API anterior a la PR 84',
  'Make the next validation time out': 'Hacer que la próxima validación agote el tiempo',
  'Make the next validation unreadable': 'Hacer que la próxima validación no pueda leer el texto',
  'The connected accounts are listed again': 'Las cuentas conectadas se muestran de nuevo',
  'No connected account is listed now': 'Ahora no se muestra ninguna cuenta conectada',
};
