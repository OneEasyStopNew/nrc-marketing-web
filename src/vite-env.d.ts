/// <reference types="vite/client" />

/** Set by vite.config.ts (define): the short commit this build was made from, and its UTC build day. */
declare const __BUILD_ID__: string;
declare const __BUILD_DATE__: string;
declare const __APP_VERSION__: string;

interface ImportMetaEnv {
  readonly VITE_AUTH_MODE?: string;
  readonly VITE_ALLOW_SIMULATION?: string;
  readonly VITE_API_BASE_URL?: string;
  readonly VITE_COGNITO_REGION?: string;
  readonly VITE_COGNITO_USER_POOL_ID?: string;
  readonly VITE_COGNITO_CLIENT_ID?: string;
  readonly VITE_COGNITO_DOMAIN?: string;
  readonly VITE_COGNITO_SCOPES?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
