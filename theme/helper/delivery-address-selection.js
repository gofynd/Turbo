import { getHeaderMapPoint } from "../components/header/location-modal/header-location-map";

// A location or retained guest draft does not yet identify an account-owned
// shipping address. Never infer that address from a matching pincode or a
// previously selected cart address.
export const needsDeliveryAddress = (address) =>
  Boolean(
    !address?.id && (address?.geo_location || address?.delivery_address_draft)
  );

export const hasDeliveryAddressDetails = (address) =>
  Boolean(
    address?.id ||
    address?.delivery_address_draft ||
    address?.geo_location ||
    address?.address ||
    address?.area ||
    address?.landmark ||
    address?.sector ||
    address?.city ||
    address?.state
  );

export const getEffectiveDeliveryAddress = (selectedAddress, restoredAddress) =>
  selectedAddress || restoredAddress || null;

export const getDeliveryCustomerIdentity = (fpi) => {
  const state = fpi?.store?.getState?.();
  if (!fpi?.getters?.LOGGED_IN?.(state)) return "guest";
  return `member:${fpi?.getters?.USER_DATA?.(state)?.user_id || ""}`;
};

export const ownsDeliveryAddress = (addresses, id) =>
  id != null &&
  id !== "" &&
  Array.isArray(addresses) &&
  addresses.some((address) => String(address?.id) === String(id));

// Keep the entered delivery details as a draft after login. The previous ID
// cannot identify the new customer's saved address; checkout must save/confirm
// this draft first. Persist it too so a reload cannot restore the guest ID.
export const clearDeliveryAddressId = (fpi, address) => {
  const draft = {
    ...getNewAddressLocationDraft(address, address),
    delivery_address_draft: true,
  };
  ["name", "phone", "email", "address_type", "country_phone_code"].forEach(
    (key) => {
      if (address?.[key] != null) draft[key] = address[key];
    }
  );
  if (!draft.country_phone_code && address?.country_code)
    draft.country_phone_code = address.country_code;
  fpi.custom.setValue("selectedAddress", draft);
  try {
    if (typeof localStorage !== "undefined")
      localStorage.setItem("selectedAddress", JSON.stringify(draft));
  } catch {
    // The in-memory location remains usable when storage is unavailable.
  }
  return draft;
};

// Seed a new address at the selected saved location without editing that saved
// address or copying its recipient, address type, or default-address settings.
export const getNewAddressLocationDraft = (
  selectedAddress,
  fallback = null
) => {
  if (!selectedAddress?.id) return fallback;
  const draft = {};
  [
    "address",
    "area",
    "landmark",
    "sector",
    "city",
    "state",
    "country",
    "country_iso_code",
    "area_code",
    "pincode",
  ].forEach((key) => {
    if (selectedAddress[key] != null) draft[key] = selectedAddress[key];
  });
  if (selectedAddress.geo_location) {
    draft.geo_location = { ...selectedAddress.geo_location };
  }
  return draft;
};

// A saved address belongs to its recipient, so a new address form starts from
// it only when the form opens on a map: its map point positions the pin and
// the map pick refines the address lines. Otherwise the form starts empty and
// the customer's own contact details are filled from their profile. Locations
// that are not a saved address (map pick, pincode, guest draft) keep fallback.
export const getNewAddressFormSeed = (
  selectedAddress,
  fallback = null,
  isMapEnabled = false
) => {
  if (!selectedAddress?.id) return fallback;
  const point = getHeaderMapPoint(selectedAddress);
  // 0,0 is not a delivery location; it marks an address saved without a pin.
  if (!isMapEnabled || !point || (point.lat === 0 && point.lng === 0))
    return null;
  return getNewAddressLocationDraft(selectedAddress);
};

// The header stores a pincode-only location ({ area_code, pincode }), but the
// pincode lookup that verified it saved its city and state in LOCATION_DETAILS.
// A new address form seeded from that location fills its empty city and state
// from there instead of asking the customer to retype them. Only for a plain
// pincode location (map picks and drafts own their locality), the same pincode
// and country, and fields in this country's address form; entered values win.
export const withPincodeLocality = (
  address,
  locationDetails,
  countryIso,
  addressFields
) => {
  if (
    !address ||
    address.id ||
    address.geo_location ||
    address.delivery_address_draft ||
    !locationDetails ||
    !countryIso ||
    !Array.isArray(addressFields)
  ) {
    return address;
  }
  const pincode = String(address.area_code ?? address.pincode ?? "").trim();
  const locationPincode = String(
    locationDetails.pincode ?? locationDetails.area_code ?? ""
  ).trim();
  if (
    !pincode ||
    pincode !== locationPincode ||
    locationDetails.country_iso_code !== countryIso ||
    (address.country_iso_code && address.country_iso_code !== countryIso)
  ) {
    return address;
  }
  const slugs = new Set(addressFields.map((field) => field?.slug));
  let filled = null;
  ["city", "state"].forEach((key) => {
    const value = locationDetails[key];
    if (!slugs.has(key) || !value || String(address[key] ?? "").trim()) return;
    filled = filled || { ...address };
    filled[key] = value;
  });
  // Keep the same object when nothing changed so the form is not reset.
  return filled || address;
};

// Contact details a customer typed into an unsaved delivery draft are not tied
// to its country, unlike its region fields. A saved address's recipient is
// never copied into a new address. Returns null when there is nothing to keep.
export const getDeliveryDraftContact = (address) => {
  if (!address || address.id) return null;
  const contact = {};
  ["name", "email"].forEach((key) => {
    if (address[key]) contact[key] = address[key];
  });
  return Object.keys(contact).length ? contact : null;
};

// LOCATION_DETAILS read at action time, like readDeliveryAddress below.
export const readLocationDetails = (fpi, fallback = null) => {
  try {
    const state = fpi?.store?.getState?.();
    return fpi?.getters?.LOCATION_DETAILS?.(state) || fallback;
  } catch {
    return fallback;
  }
};

// Read at action time as well as render time: multiple cart/modal instances
// can share the same store while an address request is still in flight.
export const readDeliveryAddress = (fpi, fallback = null) => {
  try {
    const state = fpi?.store?.getState?.();
    const selected = fpi?.getters?.CUSTOM_VALUE?.(state)?.selectedAddress;
    if (selected) return selected;
  } catch {
    // A hook snapshot or persisted selection can still be available.
  }
  if (fallback) return fallback;
  try {
    if (typeof window !== "undefined") {
      return JSON.parse(
        window.localStorage.getItem("selectedAddress") || "null"
      );
    }
  } catch {
    // Storage can be unavailable in private browsing or contain malformed data.
  }
  return null;
};

export const getDeliverySelectionKey = (address) =>
  JSON.stringify([
    address?.id == null ? null : String(address.id),
    address?.country_iso_code,
    address?.area_code || address?.pincode,
    address?.geo_location?.latitude,
    address?.geo_location?.longitude,
    address?.address,
    address?.city,
    address?.state,
  ]);
