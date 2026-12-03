// Outbound host allowlists. Every request the server makes is checked against one of these.

/** www.pinterest.com, regional subdomains (es.pinterest.com) and country domains (pinterest.co.uk). */
const PINTEREST_PAGE_HOST = /^(?:www\.|[a-z]{2}\.)?pinterest\.(?:com|[a-z]{2}|co\.[a-z]{2}|com\.[a-z]{2})$/;

export const isPinterestPageHost = (hostname: string): boolean => PINTEREST_PAGE_HOST.test(hostname);

/** Hosts a pin.it short link may pass through: pin.it → api.pinterest.com → a pin page. */
export const isShortLinkHost = (hostname: string): boolean =>
  hostname === "pin.it" || hostname === "api.pinterest.com" || isPinterestPageHost(hostname);

/** Pinterest's image CDN. */
export const isImageHost = (hostname: string): boolean => hostname === "i.pinimg.com";

/** The server always builds pin page URLs itself on this origin; user input only supplies the ID. */
export const PIN_PAGE_ORIGIN = "https://www.pinterest.com";
