// The platform SDK sends these cookies with every storefront GraphQL request.
// They decide the currency, country, language and delivery location the API
// prices and filters for, but they never appear in query variables. Any
// client-side cache of API responses must include them in its key, otherwise
// a country/currency/pincode switch replays data priced for the old context.
const REQUEST_CONTEXT_COOKIES = ["app_i18n_details", "app_location_details"];

/**
 * Returns a string identifying the request context the next API call will be
 * made with. Read at call time so it always matches the cookies the request
 * actually sends. Returns "" on the server (client caches are browser-only).
 */
export const getRequestContextKey = () => {
  if (typeof document === "undefined") return "";
  try {
    const cookies = (document.cookie || "")
      .split(";")
      .map((cookie) => cookie.trim());
    return REQUEST_CONTEXT_COOKIES.map((name) => {
      const prefix = `${name}=`;
      const match = cookies.find((cookie) => cookie.startsWith(prefix));
      return match ? match.slice(prefix.length) : "";
    }).join("|");
  } catch (error) {
    return "";
  }
};

/**
 * Scopes a cache key to the current request context.
 */
export const withRequestContext = (key) => `${key}::${getRequestContextKey()}`;
