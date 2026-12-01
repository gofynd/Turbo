// Preserve current and legacy Address2Input fields. The SDK's bundled schema
// includes legacy inputs omitted from its generated types. UI form state and
// GraphQL object metadata must still stay out of the mutation payload.
const addressInputFields = [
  "_custom_json",
  "address",
  "address_type",
  "area",
  "area_code",
  "area_code_slug",
  "checkout_mode",
  "city",
  "country",
  "country_code",
  "country_iso_code",
  "country_phone_code",
  "created_by_user_id",
  "email",
  "geo_location",
  "google_map_point",
  "id",
  "is_active",
  "is_default_address",
  "landmark",
  "meta",
  "name",
  "phone",
  "pincode",
  "sector",
  "state",
  "state_code",
  "tags",
  "user_id",
];

const isCoordinate = (value) =>
  (typeof value === "number" || typeof value === "string") &&
  String(value).trim() !== "" &&
  Number.isFinite(Number(value));

export const getAddressInput = (address = {}, { isNew = false } = {}) => {
  const input = {};
  addressInputFields.forEach((key) => {
    if (
      address[key] !== undefined &&
      !(
        isNew &&
        ["id", "user_id", "created_by_user_id", "is_active"].includes(key)
      )
    )
      input[key] = address[key];
  });
  if (input.geo_location) {
    const { latitude, longitude } = input.geo_location;
    if (latitude === "" && longitude === "") delete input.geo_location;
    else input.geo_location = { latitude, longitude };
  }
  // Older saved addresses may only contain the legacy GeoJSON point. Also
  // supply the canonical location so both address formats retain the pin.
  if (!input.geo_location && address.google_map_point?.type === "Point") {
    const { coordinates } = address.google_map_point;
    if (
      Array.isArray(coordinates) &&
      coordinates.length >= 2 &&
      coordinates.slice(0, 2).every(isCoordinate)
    ) {
      const [longitude, latitude] = coordinates.map(Number);
      if (Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180)
        input.geo_location = { latitude, longitude };
    }
  }
  // country_code is the deprecated phone prefix, not the country ISO code.
  if (
    !input.country_phone_code &&
    /^\+?\d{1,4}$/.test(String(address.country_code || ""))
  )
    input.country_phone_code = `+${String(address.country_code).replace(/^\+/, "")}`;
  if (input.country_code && input.country_phone_code)
    input.country_code = input.country_phone_code;
  // When the customer moves the pin, do not send the old GeoJSON coordinates
  // alongside the new canonical location.
  if (input.google_map_point?.type === "Point" && input.geo_location) {
    const { latitude, longitude } = input.geo_location;
    if (
      isCoordinate(latitude) &&
      isCoordinate(longitude) &&
      Math.abs(Number(latitude)) <= 90 &&
      Math.abs(Number(longitude)) <= 180
    )
      input.google_map_point = {
        ...input.google_map_point,
        coordinates: [Number(longitude), Number(latitude)],
      };
  }
  // The editable postcode is area_code. Do not retain an older header/map
  // pincode alias when the customer changes it in the form.
  if (input.area_code && "pincode" in input) input.pincode = input.area_code;
  return input;
};

export const getAddressFieldErrors = (errors = []) =>
  (Array.isArray(errors) ? errors : []).reduce(
    (fields, error) => ({
      ...fields,
      ...(error?.details?.field_errors || {}),
      ...(error?.extensions?.details?.field_errors || {}),
    }),
    {}
  );
