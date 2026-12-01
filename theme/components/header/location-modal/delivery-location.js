import { LOCALITY, DELIVERY_PROMISE } from "../../../queries/logisticsQuery";
import { getAddressFromComponents } from "../../../helper/utils";
import { COUNTRY_DETAILS } from "../../../queries/internationlQuery";
import { getDeliverySelectionKey } from "../../../helper/delivery-address-selection";
import { GOOGLE_GEOCODE_LANGUAGE } from "./header-location-map";
import { getGoogleLocalityCandidates } from "./header-location-resolve";

// One queue per storefront instance: LOCALITY changes a shared location cookie.
// Serializing the entire transaction keeps promises tied to the right location.
const sessions = new WeakMap();
const REVALIDATE_AFTER_MS = 30000;
const LOCATION_COOKIE = "app_location_details";

// Same format as fdk-store's setCookie (URI-encoded JSON, 1 day), so the SDK
// and the server read it exactly like a cookie the SDK wrote itself.
export const setLocationCookie = (value) => {
  if (typeof document === "undefined") return;
  const expires = new Date(Date.now() + 24 * 60 * 60 * 1000).toUTCString();
  document.cookie = `${LOCATION_COOKIE}=${encodeURIComponent(
    JSON.stringify(value)
  )}; expires=${expires}; path=/; Secure; SameSite=None;`;
};

const captureLocation = (fpi) => {
  const state = fpi.store?.getState?.();
  return {
    details: { ...(fpi.getters?.LOCATION_DETAILS?.(state) || {}) },
    pincodeDetails: { ...(fpi.getters?.PINCODE_DETAILS?.(state) || {}) },
    cookie:
      typeof document === "undefined"
        ? null
        : document.cookie
            ?.split(";")
            .map((value) => value.trim())
            .find((value) => value.startsWith(`${LOCATION_COOKIE}=`)) || null,
  };
};

const restoreEmptySelection = async (fpi, previous, isCurrent) => {
  // The SDK publishes LOCATION_DETAILS in a zero-delay timer after writing its
  // cookie. Wait for that publication before restoring, while holding our queue.
  await new Promise((resolve) => {
    setTimeout(resolve, 0);
  });
  if (!isCurrent()) return;
  if (typeof document !== "undefined") {
    document.cookie = previous.cookie
      ? `${previous.cookie}; max-age=86400; path=/; SameSite=None; Secure`
      : `${LOCATION_COOKIE}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/;`;
  }
  if (typeof fpi.setLocationDetails === "function")
    fpi.setLocationDetails(previous.details);
  else {
    // CUSTOM_STORE_KEYS.LOCATION_DETAILS in fdk-store-gql. Restoring this as
    // well prevents executeFetch from recreating the canceled cookie from state.
    fpi.custom.setValue("locationDetailsKey", previous.details);
  }
  fpi.store?.dispatch?.({
    type: "logistic/setData",
    payload: { pincode_details: previous.pincodeDetails },
  });
};

const getSession = (fpi) => {
  if (!sessions.has(fpi)) {
    sessions.set(fpi, { tail: Promise.resolve(), revision: 0 });
  }
  return sessions.get(fpi);
};

export const getLocationContext = (address, countryDetails) => {
  const fields = countryDetails?.fields?.serviceability_fields;
  if (!address || !countryDetails?.iso2 || !fields?.length) return null;
  if (
    address.country_iso_code &&
    String(address.country_iso_code).toUpperCase() !==
      String(countryDetails.iso2).toUpperCase()
  )
    return null;

  const values = fields.map((field) =>
    field === "pincode" ? address.area_code || address.pincode : address[field]
  );
  if (values.some((value) => value == null || String(value).trim() === "")) {
    return null;
  }
  const payload = { country: countryDetails.iso2 };
  fields.forEach((field, index) => {
    if (index === fields.length - 1) {
      payload.locality = field;
      payload.localityValue = String(values[index]);
    } else {
      payload[field] = values[index];
    }
  });
  const { latitude, longitude } = address.geo_location || {};
  const hasCoordinates =
    typeof latitude === "number" &&
    Number.isFinite(latitude) &&
    typeof longitude === "number" &&
    Number.isFinite(longitude) &&
    Math.abs(latitude) <= 90 &&
    Math.abs(longitude) <= 180;
  // Explicitly clear coordinates when changing from a map point to pincode only.
  // The SDK merges meta into the existing cookie, so an empty meta retains old GPS.
  const meta = hasCoordinates
    ? { latitude, longitude }
    : { latitude: null, longitude: null };
  return { payload, meta, key: JSON.stringify([payload, meta]) };
};

// Serviceability fields are country specific: IN needs a pincode, AE only a
// city. Map pins must be judged against the same schema LOCALITY will use.
// Before country details load, keep the legacy postcode-only requirement.
export const getMissingServiceabilityFields = (address, countryDetails) => {
  const fields = countryDetails?.fields?.serviceability_fields;
  if (!fields?.length) {
    return address?.area_code || address?.pincode ? [] : ["pincode"];
  }
  if (getLocationContext(address, countryDetails)) return [];
  return fields
    .filter((field) => {
      const value =
        field === "pincode"
          ? address?.area_code || address?.pincode
          : address?.[field];
      return value == null || String(value).trim() === "";
    })
    .map(
      (field) =>
        countryDetails.fields.address
          ?.find((item) => item.slug === field)
          ?.display_name?.trim() || field
    );
};

// Checkout can reuse the location already applied on cart. Check both the
// displayed address and the SDK location; an address ID alone is insufficient.
export const isDeliveryAddressLocationCurrent = (
  fpi,
  address,
  fallbackCountry
) => {
  const state = fpi.store?.getState?.();
  const custom = fpi.getters?.CUSTOM_VALUE?.(state) || {};
  const country = custom.countryDetails || fallbackCountry;
  const target = getLocationContext(address, country);
  const details = fpi.getters?.LOCATION_DETAILS?.(state);
  if (!target || !details) return false;
  const applied = getLocationContext(
    {
      ...details,
      geo_location: details.geo_location || {
        latitude: details.latitude,
        longitude: details.longitude,
      },
    },
    country
  );
  return (
    target.key === applied?.key &&
    getDeliverySelectionKey(address) ===
      getDeliverySelectionKey(custom.selectedAddress)
  );
};

// Saved delivery addresses use their own country's serviceability schema.
// Fetching it must not change the header until LOCALITY has succeeded.
export const resolveDeliveryAddressLocation = async (
  fpi,
  address,
  fallbackCountry,
  allowCountryChange = false
) => {
  const state = fpi.store?.getState?.();
  const custom = fpi.getters?.CUSTOM_VALUE?.(state) || {};
  const currentCountry = custom.countryDetails || fallbackCountry;
  const iso = String(
    address?.country_iso_code || currentCountry?.iso2 || ""
  ).toUpperCase();
  const countryChanged =
    iso !== String(currentCountry?.iso2 || "").toUpperCase();
  let country = currentCountry;
  let i18n;
  if (countryChanged) {
    const enabled =
      fpi.getters?.CONFIGURATION?.(state)?.app_features?.common
        ?.international_shipping?.enabled;
    if (
      !allowCountryChange ||
      !enabled ||
      typeof fpi.setI18nDetails !== "function"
    )
      throw new Error(
        "Please select an address in the selected delivery country."
      );
    const countries =
      custom.countryCurrencies ||
      custom.globalData?.applicationConfiguration?.country_currencies ||
      [];
    const choice = countries.find((item) => item.iso2?.toUpperCase() === iso);
    if (countries.length && !choice)
      throw new Error(
        "This delivery country is not available. Please choose another address."
      );
    const result = await fpi.executeGQL(COUNTRY_DETAILS, {
      countryIsoCode: iso,
    });
    country = result?.data?.country;
    if (result?.errors?.length || country?.iso2?.toUpperCase() !== iso)
      throw new Error("Unable to load the delivery country. Please try again.");
    const current = fpi.getters?.i18N_DETAILS?.(fpi.store?.getState?.()) || {};
    const currency =
      choice?.currencies?.find(
        (item) => item.code === current.currency?.code
      ) ||
      choice?.currencies?.find((item) => item.is_default) ||
      choice?.currencies?.[0] ||
      country.currency;
    i18n = {
      ...current,
      countryCode: iso,
      country: { iso_code: iso, isd_code: country.phone_code },
      display_name: country.display_name || country.name,
      // `...current` holds the previous country's name; fdk-store would copy
      // it over the location's `country` that LOCALITY just set.
      countryName: country.display_name || country.name,
      currency: currency || current.currency,
    };
  }
  const context = getLocationContext(address, country);
  if (!context) {
    const missing = country?.fields?.serviceability_fields?.filter((field) => {
      const value =
        field === "pincode"
          ? address?.area_code || address?.pincode
          : address?.[field];
      return value == null || String(value).trim() === "";
    });
    throw new Error(
      missing?.length
        ? `Please complete the delivery address: ${missing.join(", ")}.`
        : "Please select a valid delivery location."
    );
  }
  if (countryChanged) {
    for (const field of currentCountry?.fields?.serviceability_fields || []) {
      if (!country.fields.serviceability_fields.includes(field))
        context.meta[field] = null;
    }
    context.meta.country_iso_code = country.iso2;
    context.meta.country = country.display_name || country.name;
    context.key = JSON.stringify([context.payload, context.meta]);
  }
  return { context, country, countryChanged, i18n };
};

export const commitDeliveryCountry = (fpi, resolved) => {
  if (!resolved.countryChanged) return;
  // LOCALITY meta already contains this ISO, so the SDK retains the new
  // coordinates/locality when updating the international cookie.
  fpi.setI18nDetails(resolved.i18n);
  fpi.custom.setValue("countryDetails", resolved.country);
};

const isNotServiceable = (error) => {
  const status = Number(
    error?.status_code || error?.statusCode || error?.extensions?.status_code
  );
  const message = String(
    error?.message || error?.details?.message || ""
  ).toLowerCase();
  return status === 400 && /not[ _]serviceable/.test(message);
};

const setUnknown = (fpi, isError) => {
  fpi.custom.setValue("is_serviceable", undefined);
  fpi.custom.setValue("serviceabilityInfo", {
    deliveryTat: undefined,
    isServicibilityError: isError,
  });
};

export const clearDeliveryLocation = (fpi) => {
  const session = getSession(fpi);
  session.revision += 1;
  session.active = null;
  session.completed = null;
  setUnknown(fpi, false);
};

export const syncDeliveryLocation = (fpi, context, options = {}) => {
  const {
    force = false,
    checkPromise = true,
    onLocality,
    isStillValid,
    joinPending = false,
  } = options;
  const session = getSession(fpi);
  const key = JSON.stringify([context.key, checkPromise]);
  if (
    session.active &&
    ((session.active.key === key && (!onLocality || joinPending)) ||
      (!onLocality &&
        (session.active.previousContextKey === context.key ||
          session.active.targetContextKey === context.key)))
  ) {
    // Header/PDP restoration can observe either the old location or the newly
    // committed one. Country transitions add cookie metadata that restoration
    // does not send; both represent the same in-flight delivery selection.
    return session.active.promise;
  }
  if (
    !force &&
    session.completed?.key === key &&
    Date.now() - session.completed.at < REVALIDATE_AFTER_MS
  )
    return Promise.resolve(session.completed.response);

  if (isStillValid && !isStillValid()) return Promise.resolve(undefined);
  let previousContext;
  let previousValues;
  if (isStillValid) {
    const state = fpi.store?.getState?.();
    previousValues = { ...(fpi.getters?.CUSTOM_VALUE?.(state) || {}) };
    previousContext = getLocationContext(
      previousValues.selectedAddress,
      previousValues.countryDetails
    );
  }
  const revision = ++session.revision;
  const isCurrent = () => session.revision === revision;
  session.completed = null;
  if (checkPromise) setUnknown(fpi, false);

  const promise = session.tail
    .catch(() => {})
    .then(async () => {
      if (!isCurrent()) return undefined;
      if (isStillValid && !isStillValid()) {
        fpi.custom.setValue("is_serviceable", previousValues.is_serviceable);
        fpi.custom.setValue(
          "serviceabilityInfo",
          previousValues.serviceabilityInfo || {}
        );
        return undefined;
      }
      let response;
      // Capture immediately before LOCALITY, after any queued work has settled.
      const previousLocation = isStillValid ? captureLocation(fpi) : null;
      try {
        response = await fpi.executeGQL(LOCALITY, context.payload, {
          meta: context.meta,
        });
        if (!isCurrent()) return undefined;
        if (response?.errors?.length) throw response.errors[0];
        if (!response?.data?.locality)
          throw new Error("Unable to restore delivery location.");
      } catch (error) {
        if (isCurrent() && checkPromise) setUnknown(fpi, true);
        throw error;
      }
      if (isStillValid && !isStillValid()) {
        // LOCALITY updates the shared cookie. Restore the previous context if
        // the customer opens a modal or enters checkout during an auto-update.
        if (previousContext) {
          try {
            const restored = await fpi.executeGQL(
              LOCALITY,
              previousContext.payload,
              { meta: previousContext.meta }
            );
            if (restored?.errors?.length || !restored?.data?.locality)
              throw new Error("Unable to restore delivery location.");
            if (context.meta.country_iso_code)
              await restoreEmptySelection(fpi, previousLocation, isCurrent);
            if (isCurrent()) {
              fpi.custom.setValue(
                "is_serviceable",
                previousValues.is_serviceable
              );
              fpi.custom.setValue(
                "serviceabilityInfo",
                previousValues.serviceabilityInfo || {}
              );
            }
          } catch (error) {
            if (isCurrent()) setUnknown(fpi, true);
            throw error;
          }
        } else {
          try {
            await restoreEmptySelection(fpi, previousLocation, isCurrent);
          } catch (error) {
            if (isCurrent()) setUnknown(fpi, true);
            throw error;
          }
          if (isCurrent()) {
            fpi.custom.setValue(
              "is_serviceable",
              previousValues.is_serviceable
            );
            fpi.custom.setValue(
              "serviceabilityInfo",
              previousValues.serviceabilityInfo || {}
            );
          }
        }
        return undefined;
      }
      onLocality?.(response);
      if (!isCurrent()) return undefined;
      if (!checkPromise) {
        session.completed = { key, at: Date.now(), response };
        return response;
      }

      try {
        const result = await fpi.executeGQL(DELIVERY_PROMISE);
        if (!isCurrent()) return undefined;
        if (result?.errors?.some(isNotServiceable)) {
          fpi.custom.setValue("is_serviceable", false);
          fpi.custom.setValue("serviceabilityInfo", {
            deliveryTat: null,
            isServicibilityError: false,
          });
        } else {
          if (result?.errors?.length) throw result.errors[0];
          const tat = result?.data?.deliveryPromise?.promise;
          if (!tat || (!tat.min && !tat.max))
            throw new Error("Delivery promise unavailable.");
          fpi.custom.setValue("is_serviceable", true);
          fpi.custom.setValue("serviceabilityInfo", {
            deliveryTat: tat,
            isServicibilityError: false,
          });
        }
        session.completed = { key, at: Date.now(), response };
      } catch (error) {
        if (isCurrent()) setUnknown(fpi, true);
        // A delivery outage does not invalidate a successfully applied address.
      }
      return response;
    })
    .finally(() => {
      if (isCurrent()) session.active = null;
    });
  session.active = {
    key,
    promise,
    previousContextKey: previousContext?.key,
    targetContextKey: JSON.stringify([
      context.payload,
      { latitude: context.meta.latitude, longitude: context.meta.longitude },
    ]),
  };
  session.tail = promise;
  return promise;
};

// REST geocoding also works before the Maps JavaScript SDK has loaded.
export const reverseGeocode = async (lat, lng, mapApiKey, signal) => {
  const query = new URLSearchParams({
    latlng: `${lat},${lng}`,
    key: mapApiKey,
    language: GOOGLE_GEOCODE_LANGUAGE,
  });
  const response = await fetch(
    `https://maps.googleapis.com/maps/api/geocode/json?${query}`,
    { signal }
  );
  if (!response.ok)
    throw new Error("Unable to determine your current address.");
  const result = await response.json();
  if (result.status !== "OK" || !result.results?.length)
    throw new Error("Unable to determine your current address.");
  // Establishments and coarse results may omit a postcode. Prefer the most
  // precise result that has one, while retaining country-specific field checks.
  const place =
    result.results.find((item) =>
      item.address_components?.some((component) =>
        component.types?.includes("postal_code")
      )
    ) || result.results[0];
  return {
    ...getAddressFromComponents(place.address_components || []),
    map_locality_candidates: getGoogleLocalityCandidates(
      place.address_components
    ),
    geo_location: { latitude: lat, longitude: lng },
  };
};
