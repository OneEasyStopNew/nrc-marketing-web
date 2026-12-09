/**
 * Spanish for the screens, keyed by the English text (translate.ts). Draft by the web team,
 * 9 Dec 2026; to be checked by NRC before real users see it (the `spanish` flag in
 * config/inDevelopment.ts hides the language choice until then). Keep each `{name}` as it is.
 */
export const ES: Readonly<Record<string, string>> = {
  // Account menu
  'Account menu': 'Menú de la cuenta',
  Theme: 'Tema',
  Light: 'Claro',
  Dark: 'Oscuro',
  System: 'Sistema',
  Language: 'Idioma',
  'Change organisation': 'Cambiar organización',
  'Sign out': 'Cerrar sesión',
  Organisation: 'Organización',
  'Organisation: {name}. Change organisation': 'Organización: {name}. Cambiar organización',
  Simulation: 'Simulación',
  'Expire access token': 'Hacer caducar el token de acceso',
  'End session': 'Terminar la sesión',
  'Access token expired': 'El token de acceso caducó',
  'The next request refreshes it once and retries.': 'La próxima solicitud lo renueva una vez y vuelve a intentarlo.',
  'Session ended on the server': 'La sesión terminó en el servidor',
  'The next request fails to refresh and signs you out.': 'La próxima solicitud no podrá renovarla y cerrará tu sesión.',

  // Roles
  Creator: 'Creador',
  Reviewer: 'Revisor',
  'Policy administrator': 'Administrador de políticas',
  'Policy approver': 'Aprobador de políticas',
  Publisher: 'Publicador',
  Administrator: 'Administrador',
  'No role': 'Sin rol',

  // Side menu
  'Collapse sidebar': 'Contraer el menú lateral',
  Main: 'Principal',
  Top: 'Superior',
  Overview: 'Resumen',
  Marketing: 'Marketing',
  Home: 'Inicio',
  'Create post': 'Crear publicación',
  Validation: 'Validación',
  Media: 'Multimedia',
  Studies: 'Estudios',
  Rules: 'Reglas',
  Approvals: 'Aprobaciones',
  Publications: 'Publicaciones',
  Ads: 'Anuncios',
  'Connected accounts': 'Cuentas conectadas',
  'Social sets': 'Grupos de cuentas',
  Dashboards: 'Paneles',
  'Usage and balance': 'Uso y saldo',
  Team: 'Equipo',

  // What each section is for (menu tooltip, Home)
  'Write a brief, check it and generate the image': 'Escribe un resumen, revísalo y genera la imagen',
  'Rule findings and the evidence behind them': 'Hallazgos de las reglas y la evidencia que los respalda',
  'Images and files you may use': 'Imágenes y archivos que puedes usar',
  'The studies posts are written for, and their approved facts': 'Los estudios para los que se escriben las publicaciones y sus datos aprobados',
  'The active policy rules every post is checked against': 'Las reglas de política activas con las que se revisa cada publicación',
  'Posts waiting for a reviewer decision': 'Publicaciones que esperan la decisión de un revisor',
  'What was scheduled or published, and where': 'Lo que se programó o publicó, y dónde',
  'Run approved Facebook posts as Meta ads, and see what they spend': 'Usa publicaciones aprobadas de Facebook como anuncios de Meta y ve cuánto gastan',
  'Social accounts Marketing may post to': 'Cuentas sociales en las que Marketing puede publicar',
  'Group accounts by brand or region, and choose who may use each group': 'Agrupa cuentas por marca o región y elige quién puede usar cada grupo',
  'Image generation, validation and social posts': 'Generación de imágenes, validación y publicaciones en redes',
  'What AI generation cost and what the balance can still make': 'Lo que costó la generación con IA y lo que aún alcanza el saldo',
  'Who works in Marketing and their roles': 'Quién trabaja en Marketing y sus roles',

  // Footer
  '© {year} National Research Centers · NRC Connect by Octavo Lab AI Technology Solutions':
    '© {year} National Research Centers · NRC Connect por Octavo Lab AI Technology Solutions',
};
