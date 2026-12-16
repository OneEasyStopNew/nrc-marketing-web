/**
 * Build-time configuration (see .env.example). Every value is public: it is
 * compiled into the browser bundle, so nothing secret may be read here.
 */
export type AuthMode = 'cognito' | 'simulation' | 'devtoken';

const env = import.meta.env;
const trim = (v: string | undefined) => (v ?? '').trim();

/**
 * Explicit setting wins. Unset: simulation in `npm run dev` (dummy data, no
 * backend needed), Cognito in every build (which refuses simulation anyway).
 */
// `npm run dev:sim` (vite --mode simulation) is always simulation, whatever .env says.
const requestedMode = env.MODE === 'simulation' ? 'simulation' : trim(env.VITE_AUTH_MODE);
export const AUTH_MODE: AuthMode =
  requestedMode === 'simulation' || requestedMode === 'cognito' || requestedMode === 'devtoken'
    ? requestedMode
    : env.DEV ? 'simulation' : 'cognito';
/**
 * Build-time switch: simulation code (fake sign-in, fake API, local dummy
 * data) is compiled in only for `npm run dev` or an explicit
 * VITE_ALLOW_SIMULATION=true build. It is a constant expression, so a
 * production build drops those modules entirely instead of shipping them unused.
 */
export const SIMULATION_BUILD = import.meta.env.DEV || import.meta.env.VITE_ALLOW_SIMULATION === 'true';
/**
 * Development-token sign-in (VITE_AUTH_MODE=devtoken) exists only in
 * `npm run dev`: the dev server adds the token to proxied API calls, so there
 * is nothing a build could do with this mode. No build includes its code.
 */
export const DEVTOKEN_BUILD = import.meta.env.DEV;
/**
 * `npm run dev` only: image links from the local S3 (http://127.0.0.1:8333, the API's
 * SeaweedFS) are drawn. Every build, staging and production, accepts https image links only.
 */
export const LOCAL_HTTP_IMAGES = import.meta.env.DEV;
export const API_BASE_URL = trim(env.VITE_API_BASE_URL).replace(/\/$/, '');
export const API_PREFIX = '/v1/marketing';

export interface CognitoConfig {
  /** OIDC issuer: https://cognito-idp.{region}.amazonaws.com/{userPoolId} */
  authority: string;
  clientId: string;
  /** Managed login domain, without a trailing slash. */
  domain: string;
  scopes: string;
}

export const COGNITO: CognitoConfig = {
  authority: `https://cognito-idp.${trim(env.VITE_COGNITO_REGION) || 'us-east-1'}.amazonaws.com/${trim(env.VITE_COGNITO_USER_POOL_ID)}`,
  clientId: trim(env.VITE_COGNITO_CLIENT_ID),
  domain: trim(env.VITE_COGNITO_DOMAIN).replace(/\/$/, ''),
  scopes: trim(env.VITE_COGNITO_SCOPES) || 'openid email profile marketing/api',
};

/** Where Cognito sends the user back to. Both must be registered on the app client. */
export const redirectUri = (): string => `${window.location.origin}/auth/callback`;
export const logoutUri = (): string => `${window.location.origin}/signed-out`;

/**
 * Returns what is wrong with the configuration, or null. The app shows this
 * instead of a blank page or a half-working sign-in.
 */
export function configProblem(): string | null {
  if (AUTH_MODE === 'devtoken') {
    return DEVTOKEN_BUILD ? null : 'This build is set to development-token sign-in, which works only in `npm run dev`. Set VITE_AUTH_MODE=cognito.';
  }
  if (AUTH_MODE === 'simulation') {
    if (env.PROD && trim(env.VITE_ALLOW_SIMULATION) !== 'true') {
      return 'This build is set to simulation sign-in, which is turned off for production builds. Set VITE_AUTH_MODE=cognito.';
    }
    return null;
  }
  const missing = [
    !trim(env.VITE_COGNITO_USER_POOL_ID) && 'VITE_COGNITO_USER_POOL_ID',
    !COGNITO.clientId && 'VITE_COGNITO_CLIENT_ID',
    !COGNITO.domain && 'VITE_COGNITO_DOMAIN',
  ].filter(Boolean);
  if (missing.length) return `Sign-in is not configured. Missing: ${missing.join(', ')}.`;
  if (!COGNITO.domain.startsWith('https://')) return 'VITE_COGNITO_DOMAIN must start with https://.';
  return null;
}

/**
 * What this build was made from (vite.config.ts): the short commit and the UTC day it was built.
 * "dev" in `npm run dev`. Shown on hover over the version in the page footer, so a screen can be matched to a deploy.
 */
export const BUILD_ID: string = typeof __BUILD_ID__ === 'string' ? __BUILD_ID__ : 'dev';
export const BUILD_DATE: string = typeof __BUILD_DATE__ === 'string' ? __BUILD_DATE__ : '';
/** The app's version, from package.json: "Version 0.1.0" in the page footer. */
export const APP_VERSION: string = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "Build a0a13c1 · 15 Dec 2026"; the day is left out when it is missing or not a date. */
export function buildLabel(id: string, date: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  const month = m ? MONTHS[Number(m[2]) - 1] : undefined;
  return m && month ? `Build ${id} · ${Number(m[3])} ${month} ${m[1]}` : `Build ${id}`;
}
