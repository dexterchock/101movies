declare const __SITE_DOMAIN__: string | undefined;
declare const __SITE_ORIGIN__: string | undefined;
declare const __GUIDE_URL__: string | undefined;
declare const __GUIDE_HOST__: string | undefined;
declare const __CONTACT_EMAIL__: string | undefined;
declare const __DISABLE_DOMAIN_MOVE_CARD__: boolean | undefined;
declare const __STATIC_DATA_ORIGIN__: string | undefined;

export const SITE_DOMAIN: string =
  (typeof __SITE_DOMAIN__ === "string" && __SITE_DOMAIN__.trim()) ||
  "101movies.cc";

export const SITE_ORIGIN: string =
  (typeof __SITE_ORIGIN__ === "string" && __SITE_ORIGIN__.trim()) ||
  `https://${SITE_DOMAIN}`;

export const GUIDE_URL: string =
  (typeof __GUIDE_URL__ === "string" && __GUIDE_URL__.trim()) ||
  "https://101go.pages.dev";

export const GUIDE_HOST: string =
  (typeof __GUIDE_HOST__ === "string" && __GUIDE_HOST__.trim()) ||
  "101go.pages.dev";

export const CONTACT_EMAIL: string =
  (typeof __CONTACT_EMAIL__ === "string" && __CONTACT_EMAIL__.trim()) ||
  `email@${SITE_DOMAIN}`;

export const DISABLE_DOMAIN_MOVE_CARD: boolean =
  typeof __DISABLE_DOMAIN_MOVE_CARD__ === "boolean"
    ? __DISABLE_DOMAIN_MOVE_CARD__
    : false;

export const STATIC_DATA_ORIGIN: string =
  typeof __STATIC_DATA_ORIGIN__ === "string"
    ? __STATIC_DATA_ORIGIN__.trim().replace(/\/+$/, "")
    : "";

const IS_LOCAL_STATIC_DATA_ORIGIN =
  /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i.test(STATIC_DATA_ORIGIN);

export function isStaticDataEnabled(): boolean {
  if (STATIC_DATA_ORIGIN.length === 0) return false;
  if (typeof window === "undefined") return true;
  if (IS_LOCAL_STATIC_DATA_ORIGIN) return true;
  try {
    const origin =
      window.location.origin ||
      `${window.location.protocol}//${window.location.host}`;
    return origin === SITE_ORIGIN;
  } catch {
    return false;
  }
}
