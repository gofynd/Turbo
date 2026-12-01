// Records that the customer changed the shipping country in the header and has
// not yet chosen a saved delivery address for it. While this holds, a delivery
// address left over from the previous country (the cart's stored address, or a
// default saved address abroad) must not be used for that country.
//
// Persisted so a reload keeps it; it only applies while the header is still on
// the country it recorded, and is cleared once a saved address is selected.
const STORAGE_KEY = "headerCountrySwitch";

const storage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

export const markHeaderCountrySwitch = (iso) => {
  const value = String(iso || "").toUpperCase();
  if (!value) return;
  try {
    storage()?.setItem(STORAGE_KEY, value);
  } catch {
    // Without storage the switch still applies to the in-memory selection.
  }
};

export const clearHeaderCountrySwitch = () => {
  try {
    storage()?.removeItem(STORAGE_KEY);
  } catch {
    // Nothing to clear when storage is unavailable.
  }
};

// The country the customer switched to, if the header is still on it.
export const getHeaderCountrySwitch = (fpi) => {
  let iso = "";
  try {
    iso = String(storage()?.getItem(STORAGE_KEY) || "").toUpperCase();
  } catch {
    return "";
  }
  if (!iso) return "";
  try {
    const state = fpi?.store?.getState?.();
    const current = String(
      fpi?.getters?.i18N_DETAILS?.(state)?.countryCode || ""
    ).toUpperCase();
    return current && current === iso ? iso : "";
  } catch {
    return "";
  }
};

// The cart's stored address id, unless it predates a header country switch.
export const getCartAddressIdForCountry = (fpi, cartItems) =>
  getHeaderCountrySwitch(fpi) ? "" : cartItems?.address_id || "";
