import {
  getAddressLocalityValue,
  getAddressFieldKey,
} from "./address-localities";

export const getAddressCountryIso = (address) => {
  const country = address?.country;
  const iso =
    address?.country_iso_code ||
    country?.iso2 ||
    country?.meta?.country_code ||
    (typeof country === "string" && /^[a-z]{2}$/i.test(country) ? country : "");
  return String(iso || "").toUpperCase();
};

// The country a delivery location belongs to. A header location (a pincode, or
// a city/state/sector picked in "Deliver to") carries no country of its own,
// but the LOCALITY lookup that verified it recorded one in LOCATION_DETAILS.
// That country is used only when every location value of the address matches
// LOCATION_DETAILS. Returns "" when the country cannot be determined.
const LOCATION_MATCH_KEYS = ["pincode", "city", "state", "sector"];
const normalizeLocationValue = (value) =>
  getAddressLocalityValue(value).toLowerCase();

export const getDeliveryLocationCountryIso = (address, locationDetails) => {
  const iso = getAddressCountryIso(address);
  if (iso) return iso;
  const locationIso = String(
    locationDetails?.country_iso_code || ""
  ).toUpperCase();
  if (!address || !locationIso) return "";
  // An address keeps its postcode in area_code; LOCATION_DETAILS in pincode.
  const addressValue = (key) =>
    normalizeLocationValue(
      key === "pincode" ? (address.area_code ?? address.pincode) : address[key]
    );
  const locationValue = (key) =>
    normalizeLocationValue(
      key === "pincode"
        ? (locationDetails.pincode ?? locationDetails.area_code)
        : locationDetails[key]
    );
  const compared = LOCATION_MATCH_KEYS.filter((key) => addressValue(key));
  const matches = compared.every(
    (key) => addressValue(key) === locationValue(key)
  );
  return compared.length && matches ? locationIso : "";
};

// Changing the storefront country keeps the previous delivery location. Its
// region fields (state, city, area, postcode...) must not seed an address form
// for another country. A location whose country is unknown is kept as before.
export const isDeliveryLocationInCountry = (
  address,
  country,
  locationDetails
) => {
  const countryIso = String(country?.iso2 || "").toUpperCase();
  if (!address || !countryIso) return true;
  const iso = getDeliveryLocationCountryIso(address, locationDetails);
  return !iso || iso === countryIso;
};

export const findAddressCountry = (countries, value) => {
  const selected =
    typeof value === "object"
      ? value?.iso2 ||
        value?.meta?.country_code ||
        value?.name ||
        value?.display_name
      : value;
  return countries?.find((country) =>
    [
      country.name,
      country.display_name,
      country.iso2,
      country.meta?.country_code,
    ]
      .filter(Boolean)
      .some(
        (label) =>
          String(label).toLowerCase() === String(selected).toLowerCase()
      )
  );
};

export const getAddressCountryOptions = (countries = [], search = "") => {
  const query = String(search).trim().toLowerCase();
  return (countries || [])
    .filter((country) =>
      [country.name, country.display_name, country.iso2].some((label) =>
        String(label || "")
          .toLowerCase()
          .includes(query)
      )
    )
    .map((country) => ({
      key: country.name || country.display_name || country.iso2,
      display: country.display_name || country.name || country.iso2,
    }));
};

// A city/state/sector selection is a valid delivery location in countries whose
// serviceability schema does not ask for a postcode.
export const hasRequiredAddressLocation = (country, address) => {
  const fields = country?.fields?.serviceability_fields;
  if (!country?.iso2 || !Array.isArray(fields)) return false;
  const iso = getAddressCountryIso(address);
  if (iso && iso !== country.iso2.toUpperCase()) return false;
  return fields.every((field) =>
    Boolean(
      getAddressLocalityValue(
        address?.[getAddressFieldKey(field)] ?? address?.[field]
      )
    )
  );
};

export const isSavedAddressComplete = (address, country) => {
  if (address?.id == null || address.id === "") return false;
  const iso = getAddressCountryIso(address);
  if (iso && country?.iso2 && iso !== country.iso2.toUpperCase()) return false;
  const fields = country?.fields?.address;
  if (!fields?.length) {
    return Boolean(
      address.address &&
      address.city &&
      address.state &&
      (address.area_code || address.pincode)
    );
  }
 
  // Only check required fields that the form actually shows.
  const template = country?.fields?.address_template?.checkout_form || "";
  const isRendered = (slug) => !template || template.includes(`{${slug}}`);
  return fields
    .filter(
      (field) =>
        field.required && field.slug !== "country" && isRendered(field.slug)
    )
    .every((field) => {
      const value =
        address[getAddressFieldKey(field.slug)] ?? address[field.slug];
      return Boolean(
        getAddressLocalityValue(
          field.slug === "phone" && typeof value === "object"
            ? value?.mobile
            : value
        )
      );
    });
};
