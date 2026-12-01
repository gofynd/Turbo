// Fynd locality names (city/state lists) are English. Google otherwise answers
// in the browser language (e.g. "دبي" for Dubai), which LOCALITY cannot match.
export const GOOGLE_GEOCODE_LANGUAGE = "en";

export const getHeaderMapPoint = (address) => {
  const { latitude, longitude } = address?.geo_location || {};
  const numeric = (value) =>
    (typeof value === "number" || typeof value === "string") &&
    String(value).trim() !== "" &&
    Number.isFinite(Number(value));
  if (!numeric(latitude) || !numeric(longitude)) return null;
  const lat = Number(latitude);
  const lng = Number(longitude);
  return Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : null;
};

export const getHeaderLocationEntry = ({
  isHeaderMap,
  source,
  selectedAddress,
  addresses,
  addressesLoading,
  loggedIn,
}) => {
  if (!isHeaderMap || source !== "header") return "list";
  // An unfinished account request must not look like an empty saved list.
  if (loggedIn && (addressesLoading || !Array.isArray(addresses)))
    return "wait";
  if (addresses?.length) return "list";
  if (getHeaderMapPoint(selectedAddress)) return "map";
  if (selectedAddress?.area_code || selectedAddress?.pincode) return "postcode";
  return "current";
};

export const geocodeHeaderPostcode = async (
  address,
  mapApiKey,
  countryIso,
  signal
) => {
  const params = new URLSearchParams({
    address: String(address.area_code || address.pincode).trim(),
    key: mapApiKey,
    language: GOOGLE_GEOCODE_LANGUAGE,
  });
  const country = address.country_iso_code || countryIso;
  if (country) params.set("components", `country:${country}`);
  const response = await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?${params}`,
    { signal }
  );
  if (!response.ok) throw new Error("Unable to load the selected location.");
  const result = await response.json();
  const place = result.results?.[0];
  const point = getHeaderMapPoint({
    geo_location: {
      latitude: place?.geometry?.location?.lat,
      longitude: place?.geometry?.location?.lng,
    },
  });
  if (result.status !== "OK" || !point)
    throw new Error("Unable to load the selected location.");
  return { point, components: place.address_components || [] };
};
