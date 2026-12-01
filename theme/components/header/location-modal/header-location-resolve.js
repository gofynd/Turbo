import { FETCH_LOCALITIES } from "../../../queries/internationlQuery";
import { LOCALITY } from "../../../queries/logisticsQuery";

// Google's address levels do not line up with Fynd's serviceability lists:
// Kuwait's "City" is a governorate (Salmiya -> Hawalli), Qatar's a municipality
// (Lusail -> Al Daayen), while Saudi Arabia and Bahrain list towns. Map pins
// therefore carry every Google level as a candidate and are converted to the
// exact Fynd display name before LOCALITY / validateAddress see them.

// Most specific first: an admin-area-first order maps Jeddah to "Makkah".
const CANDIDATE_TYPES = [
  "locality",
  "postal_town",
  "administrative_area_level_2",
  "administrative_area_level_1",
  "sublocality_level_1",
  "neighborhood",
];

// Suffixes Google appends that Fynd lists omit ("Hawalli Governorate").
const ADMIN_SUFFIX =
  /\s+(governorate|governate|municipality|province|principality|region|emirate)$/;

export const normalizeLocalityName = (value) =>
  String(value ?? "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(ADMIN_SUFFIX, "")
    .trim();

export const getGoogleLocalityCandidates = (components) => {
  if (!Array.isArray(components)) return [];
  const names = [];
  CANDIDATE_TYPES.forEach((type) => {
    components
      .filter((component) => component?.types?.includes(type))
      .forEach(({ long_name: longName, short_name: shortName }) => {
        [longName, shortName].forEach((name) => {
          if (name && !names.includes(name)) names.push(name);
        });
      });
  });
  return names;
};

export const mergeLocalityCandidates = (...lists) =>
  lists
    .flat()
    .filter(Boolean)
    .filter((name, index, all) => all.indexOf(name) === index);

const isListField = (countryDetails, field) =>
  field !== "pincode" &&
  countryDetails?.fields?.address?.find((item) => item.slug === field)
    ?.input === "list";

// Pincode-only countries (IN, US, CA, ...) never need a lookup.
export const needsServiceabilityResolution = (address, countryDetails) =>
  !!address &&
  !!countryDetails?.iso2 &&
  (countryDetails.fields?.serviceability_fields || []).some((field) =>
    isListField(countryDetails, field)
  );

const listCache = new Map();

const fetchLocalityList = (fpi, payload) => {
  const key = JSON.stringify(payload);
  if (!listCache.has(key)) {
    const request = fpi
      .executeGQL(
        FETCH_LOCALITIES,
        { ...payload, pageNo: 1, pageSize: 1000 },
        { skipStoreUpdate: true }
      )
      .then((response) => {
        if (response?.errors?.length) throw response.errors[0];
        const localities = response?.data?.localities;
        const items = localities?.items || [];
        // A partial list cannot prove a name is invalid.
        items.complete =
          !localities?.page?.has_next &&
          !(localities?.page?.item_total > items.length);
        return items;
      })
      .catch((error) => {
        listCache.delete(key);
        throw error;
      });
    listCache.set(key, request);
  }
  return listCache.get(key);
};

// LOCALITY with skipStoreUpdate is a pure lookup: the location cookie is only
// written by the store reducer it skips.
const localityCache = new Map();
const lookupLocality = (fpi, payload) => {
  const key = JSON.stringify(payload);
  if (!localityCache.has(key)) {
    localityCache.set(
      key,
      fpi
        .executeGQL(LOCALITY, payload, { skipStoreUpdate: true })
        .then((response) =>
          response?.errors?.length ? null : response?.data?.locality || null
        )
        .catch(() => null)
    );
  }
  return localityCache.get(key);
};

// Google may omit the level Fynd lists (a Kuwait pin can return only the area
// "Salmiya", no governorate). Fynd knows the area's parent, so look the
// candidates up one level down and take the parent of the wanted type.
const MAX_CHILD_LOOKUPS = 3;
const findParentViaChild = async (fpi, countryDetails, field, names) => {
  const child = countryDetails.fields.address?.find(
    (item) => item.slug === field
  )?.next;
  if (!child) return null;
  const tryAt = async (index) => {
    if (index >= Math.min(names.length, MAX_CHILD_LOOKUPS)) return null;
    const locality = await lookupLocality(fpi, {
      locality: child,
      localityValue: String(names[index]),
      country: countryDetails.iso2,
    });
    const parent = locality?.localities?.find(
      (item) => item?.type === field
    )?.display_name;
    return parent || tryAt(index + 1);
  };
  return tryAt(0);
};

const stripCandidates = (address) => {
  if (!address) return address;
  const { map_locality_candidates: _candidates, ...rest } = address;
  return rest;
};

/**
 * Returns the address with list-type serviceability fields replaced by the
 * matching Fynd display name. An unmatched field is set to null so the caller
 * reports it as missing. If the list cannot be loaded, or the country has no
 * list configured, Google's values are kept (previous behaviour).
 */
export const resolveMapServiceabilityFields = async (
  fpi,
  address,
  countryDetails
) => {
  const clean = stripCandidates(address);
  if (!needsServiceabilityResolution(address, countryDetails)) return clean;
  if (
    address.country_iso_code &&
    String(address.country_iso_code).toUpperCase() !==
      String(countryDetails.iso2).toUpperCase()
  )
    return clean;

  const candidates = Array.isArray(address.map_locality_candidates)
    ? address.map_locality_candidates
    : [];
  const resolved = { ...clean };
  const parents = {};
  const fields = countryDetails.fields.serviceability_fields;
  // Fields are resolved in hierarchy order; a child list is filtered by its
  // already-resolved parents (e.g. state -> city).
  const resolveFrom = async (index) => {
    const field = fields[index];
    if (!field) return resolved;
    const key = field === "pincode" ? "area_code" : field;
    if (!isListField(countryDetails, field)) {
      if (resolved[key]) parents[field] = resolved[key];
      return resolveFrom(index + 1);
    }
    let items;
    try {
      items = await fetchLocalityList(fpi, {
        country: countryDetails.iso2,
        locality: field,
        ...parents,
      });
    } catch (error) {
      return resolved;
    }
    if (!items.length) return resolved;
    const byName = new Map();
    items.forEach((item) => {
      const name = normalizeLocalityName(item?.display_name);
      if (name && !byName.has(name)) byName.set(name, item.display_name);
    });
    const names = [resolved[key], ...candidates].filter(
      (name, index, all) => name && all.indexOf(name) === index
    );
    let match = names
      .map(normalizeLocalityName)
      .find((name) => name && byName.has(name));
    if (!match) {
      const parent = await findParentViaChild(
        fpi,
        countryDetails,
        field,
        names
      );
      const normalized = normalizeLocalityName(parent);
      if (normalized && byName.has(normalized)) match = normalized;
    }
    if (!match) {
      // Only reject a name when Fynd's full list was checked; otherwise keep
      // Google's value (previous behaviour).
      if (items.complete) resolved[key] = null;
      return resolved;
    }
    resolved[key] = byName.get(match);
    parents[field] = resolved[key];
    return resolveFrom(index + 1);
  };
  return resolveFrom(0);
};
