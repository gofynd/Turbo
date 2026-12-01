export const AUTO_LOCATION_STORAGE_KEY = "fynd_auto_location";
const owners = new WeakMap();

const storage = () => {
  try {
    return typeof window !== "undefined" ? window.localStorage : null;
  } catch {
    return null;
  }
};

export const getAutoLocationOwner = (fpi) => {
  if (!owners.has(fpi)) {
    let marker = null;
    try {
      marker = JSON.parse(
        storage()?.getItem(AUTO_LOCATION_STORAGE_KEY) || "null"
      );
      if (
        !Number.isFinite(marker?.lat) ||
        !Number.isFinite(marker?.lng) ||
        !Number.isFinite(marker?.at) ||
        Math.abs(marker.lat) > 90 ||
        Math.abs(marker.lng) > 180 ||
        marker.at > Date.now() + 5000
      )
        marker = null;
    } catch {
      marker = null;
    }
    owners.set(fpi, { marker, revision: 0, manual: false });
  }
  return owners.get(fpi);
};

export const ownsAutoLocation = (owner, address) =>
  Boolean(
    !address?.id &&
    owner.marker &&
    address?.geo_location?.latitude === owner.marker.lat &&
    address?.geo_location?.longitude === owner.marker.lng
  );

export const recordAutoLocation = (fpi, address) => {
  const owner = getAutoLocationOwner(fpi);
  owner.marker = {
    lat: address.geo_location.latitude,
    lng: address.geo_location.longitude,
    at: Date.now(),
  };
  owner.manual = false;
  try {
    storage()?.setItem(AUTO_LOCATION_STORAGE_KEY, JSON.stringify(owner.marker));
  } catch {
    // In-memory ownership still works when persistence is blocked.
  }
};

export const releaseAutoLocation = (fpi, manual = true) => {
  const owner = getAutoLocationOwner(fpi);
  owner.revision += 1;
  owner.manual = manual;
  owner.marker = null;
  try {
    storage()?.removeItem(AUTO_LOCATION_STORAGE_KEY);
  } catch {
    // A denied storage write must not prevent manual address selection.
  }
};
