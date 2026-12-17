export const SITE_ORIGIN = "https://primefreshoilmill.com";
export const SITE_NAME = "Prime Fresh Oil Mills";
export const OG_IMAGE_URL = `${SITE_ORIGIN}/images/hero.jpg`;
export const OG_IMAGE_WIDTH = "1920";
export const OG_IMAGE_HEIGHT = "1088";
export const LOGO_IMAGE_URL = `${SITE_ORIGIN}/images/emblem.png`;

export function canonicalUrl(path = "/"): string {
  if (!path || path === "/") return SITE_ORIGIN;
  return `${SITE_ORIGIN}${path.startsWith("/") ? path : `/${path}`}`;
}
