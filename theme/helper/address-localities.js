export const getAddressFieldKey = (slug) =>
  slug === "pincode" ? "area_code" : slug;

export const getAddressLocalityValue = (value) => {
  const result =
    value && typeof value === "object"
      ? (value.display_name ?? value.display ?? value.name ?? value.key ?? "")
      : value;
  return result == null ? "" : String(result).trim();
};

// Follow the country's dependency chain rather than assuming city -> area.
export const getAddressLocalityParents = (slug, fieldsMap) => {
  const parents = [];
  const visited = new Set([slug]);
  let parent = fieldsMap?.[slug]?.prev;
  while (parent && !visited.has(parent)) {
    visited.add(parent);
    if (parent !== "country") parents.unshift(parent);
    parent = fieldsMap?.[parent]?.prev;
  }
  return parents;
};

export const getAddressLocalityFilters = (slug, fieldsMap, values) => {
  const filters = {};
  for (const parent of getAddressLocalityParents(slug, fieldsMap)) {
    const value = getAddressLocalityValue(
      values?.[getAddressFieldKey(parent)] ?? values?.[parent]
    );
    if (!value) return null;
    filters[parent] = value;
  }
  return filters;
};
