import { useEffect, useMemo, useState, useRef } from "react";
import { useLocation, useParams } from "react-router-dom";
import { useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import {
  useThemeConfig,
  useThemeFeature,
  useLocalStorage,
  useDeliverPromise,
} from "../../../helper/hooks";
import qs from "qs";
import { loadCustomerDeliveryAddresses } from "../../../helper/hooks/useDeliveryAddressOwnership";
import {
  getLocationContext,
  syncDeliveryLocation,
  clearDeliveryLocation,
  resolveDeliveryAddressLocation,
  commitDeliveryCountry,
  setLocationCookie,
} from "./delivery-location";
import {
  getAddressStr,
  isRunningOnClient,
  removeCookie,
} from "../../../helper/utils";
import { refreshCurrentPageTheme } from "../../../helper/lib";
import { hasDeliveryAddressDetails } from "../../../helper/delivery-address-selection";
import { getAddressCountryIso } from "../../../helper/address-country";
import {
  markHeaderCountrySwitch,
  clearHeaderCountrySwitch,
  getHeaderCountrySwitch,
} from "../../../helper/header-country-switch";

import {
  releaseAutoLocation,
  recordAutoLocation,
  getAutoLocationOwner,
  ownsAutoLocation,
} from "./auto-location-state";

const PINCODE_STORAGE_KEY = "fynd_guest_pincode";

const isPostLogout = () => {
  try {
    return isRunningOnClient() && !!sessionStorage.getItem("fdk_post_logout");
  } catch {
    return false;
  }
};

const useHyperlocal = (fpi) => {
  const { t } = useGlobalTranslation("translation");
  const location = useLocation();
  const params = useParams();
  const {
    isServiceabilityModalOpen = false,
    selectedAddress,
    serviceabilityInfo = {},
    countryDetails,
  } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};
  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS) || {};
  const [isAddressLoading, setIsAddressLoading] = useState(true);
  const hasPincodeRestoredRef = useRef(false);
  const [_, setPersistedAddress] = useLocalStorage(
    "selectedAddress",
    null,
    (value) => {
      // After logout: do not restore location from localStorage so user starts fresh
      if (isPostLogout()) {
        hasPincodeRestoredRef.current = true;
        releaseAutoLocation(fpi);
        clearDeliveryLocation(fpi);
        clearPersistedPincode();
        fpi.custom.setValue("selectedAddress", null);
        setPersistedAddress(null);
        setIsAddressLoading(false);
        return;
      }
      if (value) {
        // A saved map address (even without an id) takes priority over the
        // legacy guest-pincode key so its exact coordinates survive a reload.
        hasPincodeRestoredRef.current = true;
        fpi.custom.setValue("selectedAddress", value);
      }
      setIsAddressLoading(false);
    }
  );

  // Finish hydration even when browser storage is blocked or malformed.
  useEffect(() => setIsAddressLoading(false), []);

  /**
   * Persist pincode to localStorage before login redirect
   * This ensures the pincode entered in header is preserved across page reload
   */
  const persistPincode = (pincode) => {
    if (!isRunningOnClient() || !pincode) return;
    try {
      localStorage.setItem(PINCODE_STORAGE_KEY, pincode);
    } catch (e) {
      // Ignore storage errors
    }
  };

  /**
   * Clear persisted pincode after it's been restored
   */
  const clearPersistedPincode = () => {
    if (!isRunningOnClient()) return;
    try {
      localStorage.removeItem(PINCODE_STORAGE_KEY);
    } catch (e) {
      // Ignore storage errors
    }
  };

  /**
   * Get persisted pincode from localStorage
   */
  const getPersistedPincode = () => {
    if (!isRunningOnClient()) return null;
    try {
      return localStorage.getItem(PINCODE_STORAGE_KEY);
    } catch (e) {
      return null;
    }
  };

  const { globalConfig } = useThemeConfig({ fpi });
  const { getFormattedPromise } = useDeliverPromise({ fpi });

  const { isServiceability, isServiceabilityMandatory } = useThemeFeature({
    fpi,
  });

  const isLoggedIn = useGlobalStore(fpi?.getters?.LOGGED_IN);
  const user = useGlobalStore(fpi?.getters?.USER_DATA);
  const { address = [] } = useGlobalStore(fpi?.getters?.ADDRESS) || {};

  const { is_delivery_promise: isDeliveryPromise } = globalConfig;
  const { deliveryTat, isServicibilityError } = serviceabilityInfo;

  /**
   * Restore pincode from localStorage after login/page reload
   * This runs once on mount to restore the pincode that was set before login
   *
   * Only restore a bare pincode when there is no address/location draft in
   * memory or storage. Removing a guest ID must not make its details disposable.
   */
  useEffect(() => {
    // Wait for address loading to complete first
    if (isAddressLoading) {
      return;
    }

    if (hasPincodeRestoredRef.current) {
      return;
    }

    const persistedPincode = getPersistedPincode();

    // Check localStorage for full address FIRST, before any restoration
    const storedAddress = isRunningOnClient()
      ? (() => {
          try {
            const item = localStorage.getItem("selectedAddress");
            if (item) {
              return JSON.parse(item);
            }
            return null;
          } catch {
            return null;
          }
        })()
      : null;

    if (
      !persistedPincode ||
      hasDeliveryAddressDetails(selectedAddress) ||
      hasDeliveryAddressDetails(storedAddress)
    ) {
      // Mark as done even if we're skipping, to prevent re-runs
      hasPincodeRestoredRef.current = true;
      return;
    }

    if (!countryDetails?.iso2) return;

    hasPincodeRestoredRef.current = true;

    // Double-check localStorage right before writing to prevent race conditions
    // This is a final safeguard against any timing issues
    const finalCheck = isRunningOnClient()
      ? (() => {
          try {
            const item = localStorage.getItem("selectedAddress");
            if (item && item !== "null") {
              const parsed = JSON.parse(item);
              return hasDeliveryAddressDetails(parsed);
            }
            return false;
          } catch {
            return false;
          }
        })()
      : false;

    if (finalCheck) {
      return;
    }

    const pincodeAddress = {
      area_code: persistedPincode,
      pincode: persistedPincode,
    };

    fpi.custom.setValue("selectedAddress", pincodeAddress);
    setPersistedAddress(pincodeAddress);
  }, [
    // ensure effect runs when country details ready and address loading is complete
    // Don't depend on selectedAddress as it causes re-runs when address is restored
    countryDetails?.iso2,
    isAddressLoading,
    // Only run once - don't depend on selectedAddress to prevent re-runs
  ]);

  /**
   * Persist current pincode to localStorage whenever it changes
   * This ensures pincode is saved before any page redirect (like login)
   *
   * Only persist this fallback when selectedAddress is pincode-only.
   * If we have a full address, don't persist the pincode separately as it will
   * overwrite the full address on refresh.
   *
   * CRITICAL: Also check localStorage to see if there's already a full address stored.
   * A full address or draft in storage takes priority during hydration.
   *
   */
  useEffect(() => {
    // Wait for address loading to complete first
    if (isAddressLoading || (isPostLogout() && !selectedAddress)) {
      return;
    }

    // Check localStorage for full address - don't persist pincode if full address exists
    // Do this FIRST before any other operations
    const storedAddress = isRunningOnClient()
      ? (() => {
          try {
            const item = localStorage.getItem("selectedAddress");
            if (!item || item === "null") {
              return null;
            }
            const parsed = JSON.parse(item);
            return parsed;
          } catch {
            return null;
          }
        })()
      : null;

    const hasFullAddressInStorage = hasDeliveryAddressDetails(storedAddress);

    // If there's a full address in localStorage, just clear pincode and return
    // Don't do anything else - the full address will be restored by useLocalStorage
    if (hasFullAddressInStorage) {
      clearPersistedPincode();
      return;
    }

    const currentPincode =
      selectedAddress?.area_code ||
      selectedAddress?.pincode ||
      locationDetails?.pincode;
    const hasFullAddressInState = hasDeliveryAddressDetails(selectedAddress);

    // Only persist pincode if:
    // 1. We have a pincode
    // 2. We don't have a full address in state
    // 3. We don't have a full address in localStorage (already checked above)
    if (currentPincode && !hasFullAddressInState) {
      persistPincode(currentPincode);
    } else if (hasFullAddressInState) {
      clearPersistedPincode();
    }
  }, [
    locationDetails?.pincode,
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    selectedAddress?.id,
    isAddressLoading,
  ]);

  const updatedSelectedAddress = async (address, options = {}) => {
    const {
      source = "manual",
      canApply,
      checkPromise = !!(isServiceability && isDeliveryPromise),
      refreshPage = true,
    } = options;
    if (source !== "auto" && source !== "saved-default") {
      releaseAutoLocation(fpi);
      if (globalConfig?.auto_detect_location)
        fpi.custom.setValue("autoLocationStatus", "manual");
    }
    const owner = getAutoLocationOwner(fpi);
    const { revision } = owner;
    const resolved = await resolveDeliveryAddressLocation(
      fpi,
      address,
      countryDetails,
      source === "manual" && !!address?.id
    );
    if (owner.revision !== revision || (canApply && !canApply()))
      return undefined;
    const valid = () =>
      owner.revision === revision && (!canApply || canApply());

    return syncDeliveryLocation(fpi, resolved.context, {
      force: true,
      joinPending: source === "saved-default",
      isStillValid: canApply || resolved.countryChanged ? valid : undefined,
      checkPromise,
      onLocality: () => {
        commitDeliveryCountry(fpi, resolved);
        if (source === "auto") recordAutoLocation(fpi, address);
        if (source === "saved-default") {
          releaseAutoLocation(fpi);
          fpi.custom.setValue("autoLocationStatus", "manual");
        }
        fpi.custom.setValue("selectedAddress", address);
        setPersistedAddress(address);
        if (address?.id) {
          clearPersistedPincode();
          // A saved address is now the delivery choice for this country.
          clearHeaderCountrySwitch();
        }
        if (!refreshPage) return;
        const filterQuery = qs.parse(location?.search || "", {
          ignoreQueryPrefix: true,
        });
        refreshCurrentPageTheme({
          fpi,
          router: {
            params,
            filterQuery,
            pathname: location?.pathname,
            path: location?.pathname,
            search: location?.search,
          },
        });
      },
    });
  };

  const handleLocationUpdate = async (address) => {
    if (!address) return;
    const response = await updatedSelectedAddress(address);
    if (response) {
      fpi.custom.setValue("isServiceabilityModalOpen", false);
      fpi.custom.setValue("serviceabilityModalSource", null);
    }
    return response;
  };

  const openServiceabilityModal = ({ source = "manual" } = {}) => {
    fpi.custom.setValue("serviceabilityModalSource", source);
    fpi.custom.setValue("serviceabilityModalDismissed", false);
    fpi.custom.setValue("isServiceabilityModalOpen", true);
  };

  const closeServiceabilityModal = ({ forCheckout = false } = {}) => {
    const live = fpi.getters.CUSTOM_VALUE?.(fpi.store?.getState?.()) || {};
    // An explicit clear in the store must not fall back to a stale render's
    // previously selected address.
    const currentAddress = Object.prototype.hasOwnProperty.call(
      live,
      "selectedAddress"
    )
      ? live.selectedAddress
      : selectedAddress;
    // Check if user has selected any address/pincode
    // selectedAddress can be:
    // 1. null/undefined - no selection
    // 2. Object with id - full address selected
    // 3. Object without id but with area_code/pincode - pincode-only selected (valid selection)
    const hasAnySelection =
      currentAddress &&
      (currentAddress.id ||
        currentAddress.area_code ||
        currentAddress.pincode ||
        getLocationContext(
          currentAddress,
          live.countryDetails || countryDetails
        ));

    // Checkout collects its own address. Only that route may programmatically
    // close the header prompt before a location has been selected.
    const checkoutOwnsAddressSelection =
      forCheckout && /(^|\/)cart\/checkout\/?$/.test(location.pathname);
    if (
      isServiceabilityMandatory &&
      !hasAnySelection &&
      !checkoutOwnsAddressSelection
    ) {
      return false;
    }
    fpi.custom.setValue("isServiceabilityModalOpen", false);
    fpi.custom.setValue("serviceabilityModalSource", null);
    return true;
  };

  const dismissServiceabilityModal = () => {
    // Explicit dismissal must use the same mandatory guard as automatic close.
    if (!closeServiceabilityModal()) return false;
    fpi.custom.setValue("serviceabilityModalDismissed", true);
    return true;
  };

  /**
   * Clear the selected address from both global store and localStorage
   * Also clears the persisted pincode
   */
  const clearSelectedAddress = () => {
    releaseAutoLocation(fpi, false);
    if (globalConfig?.auto_detect_location)
      fpi.custom.setValue("autoLocationStatus", "idle");
    clearDeliveryLocation(fpi);
    fpi.custom.setValue("selectedAddress", null);
    setPersistedAddress(null);
    clearPersistedPincode();
  };

  /**
   * The customer changed the shipping country in the header. The previous
   * country's delivery address and location no longer apply, so the cart and
   * checkout start empty for the new country. When the header asked for this
   * country's serviceability fields (pincode, city, ...), `location` holds
   * them and becomes the delivery location; no saved address is selected.
   * A logged-in customer's default address in the new country is then picked
   * up by the saved-default effect below.
   */
  const resetDeliveryForCountrySwitch = (countryIso, location = null) => {
    // The customer chose this country; auto-detect must not refill it.
    releaseAutoLocation(fpi, true);
    if (globalConfig?.auto_detect_location)
      fpi.custom.setValue("autoLocationStatus", "manual");
    clearDeliveryLocation(fpi);
    clearPersistedPincode();
    markHeaderCountrySwitch(countryIso);
    if (location) {
      // LOCALITY for this location already updated LOCATION_DETAILS/cookie.
      fpi.custom.setValue("selectedAddress", location);
      setPersistedAddress(location);
      return;
    }
    fpi.custom.setValue("selectedAddress", null);
    setPersistedAddress(null);
    // Keep only the country: dropping the location entirely leaves no
    // country_iso_code, and the global provider then reverts the header to
    // the default country (e.g. on a reload before any API call).
    const iso = String(countryIso || "").toUpperCase();
    const current = fpi.getters?.LOCATION_DETAILS?.(fpi.store?.getState?.());
    const countryLocation = iso ? { country_iso_code: iso } : null;
    if (
      countryLocation &&
      current?.country &&
      String(current.country_iso_code || "").toUpperCase() === iso
    )
      countryLocation.country = current.country;
    try {
      if (typeof fpi.setLocationDetails === "function")
        fpi.setLocationDetails(countryLocation);
      // CUSTOM_STORE_KEYS.LOCATION_DETAILS in fdk-store-gql.
      else fpi.custom.setValue("locationDetailsKey", countryLocation);
    } catch {
      // The cookie written below still carries the country to the server.
    }
    fpi.store?.dispatch?.({
      type: "logistic/setData",
      payload: { pincode_details: {} },
    });
    if (countryLocation) setLocationCookie(countryLocation);
    else removeCookie("app_location_details");
  };

  const isHeaderServiceability = useMemo(() => {
    // No delivery location to choose: cart/checkout own it, the order is
    // already placed (status, tracking, cancel/return, refund), or the page
    // is about the account itself.
    const hiddenRoutes = [
      /^\/cart\/bag\/?$/,
      /^\/cart\/checkout$/,
      /^\/cart\/order-status(\/.*)?$/,
      /^\/profile\/orders(\/shipment\/\w+)?$/,
      /^\/profile\/orders\/shipment\/update(\/.*)?$/,
      /^\/profile\/(details|profile-tabs|phone|email|address)\/?$/,
      /^\/wishlist\/?$/,
      /^\/auth(\/.*)?$/,
      /^\/order-tracking(\/.*)?$/,
      /^\/refund(\/.*)?$/,
    ];
    if (hiddenRoutes.some((route) => route.test(location.pathname))) {
      return false;
    }
    return isServiceability;
  }, [location.pathname, isServiceability]);

  const deliveryPromise = useMemo(() => {
    if (!isDeliveryPromise || !isServiceability) return null;

    if (isServicibilityError) return null;

    // Only a confirmed unserviceable response sets deliveryTat to null.
    if (deliveryTat === null) {
      return t("resource.header.not_serviceable");
    }

    return getFormattedPromise(deliveryTat);
  }, [
    deliveryTat,
    isServicibilityError,
    isDeliveryPromise,
    isServiceability,
    t,
    getFormattedPromise,
  ]);

  const context = getLocationContext(selectedAddress, countryDetails);
  const contextKey = context?.key;

  useEffect(() => {
    if (isAddressLoading || !isServiceability || !context) return;
    const sync = (force = false) =>
      syncDeliveryLocation(fpi, context, {
        force,
        checkPromise: !!isDeliveryPromise,
      }).catch(() => {
        // The coordinator records a retryable error without claiming unserviceability.
      });
    sync();
    const onResume = () => {
      if (document.visibilityState === "visible") sync();
    };
    const onOnline = () => sync(true);
    document.addEventListener("visibilitychange", onResume);
    window.addEventListener("focus", onResume);
    window.addEventListener("pageshow", onResume);
    window.addEventListener("online", onOnline);
    return () => {
      document.removeEventListener("visibilitychange", onResume);
      window.removeEventListener("focus", onResume);
      window.removeEventListener("pageshow", onResume);
      window.removeEventListener("online", onOnline);
    };
  }, [fpi, isAddressLoading, isServiceability, isDeliveryPromise, contextKey]);

  useEffect(() => {
    if (isServiceability && isLoggedIn && user?.user_id) {
      loadCustomerDeliveryAddresses(fpi, { reuseVerified: true }).catch(
        () => {}
      );
    }
  }, [fpi, isServiceability, isLoggedIn, user?.user_id]);

  useEffect(() => {
    // Don't auto-select default address if there's a persisted pincode
    // This preserves the pincode entered before login
    const persistedPincode = getPersistedPincode();
    if (persistedPincode || isPostLogout()) {
      return;
    }

    if (
      !isAddressLoading &&
      isServiceability &&
      !!address?.length &&
      !selectedAddress
    ) {
      // After a header country switch only a default address in that country
      // may be applied; one abroad would switch the header country back.
      const switchedIso = getHeaderCountrySwitch(fpi);
      if (switchedIso) {
        // Wait until the new country's details are loaded.
        if (String(countryDetails?.iso2 || "").toUpperCase() !== switchedIso)
          return;
        // Same rule as below (default with a map point), limited to the
        // switched country. The cart applies its own in-country default.
        const countryDefault = address.find(
          (item) =>
            item?.is_default_address &&
            item?.geo_location &&
            getAddressCountryIso(item) === switchedIso
        );
        if (countryDefault)
          handleLocationUpdate(countryDefault).catch(() => {});
        return;
      }
      const defaultAddress = address.find(
        (address) => address.is_default_address
      );
      if (defaultAddress && defaultAddress.geo_location) {
        handleLocationUpdate(defaultAddress).catch(() => {});
      }
    }
  }, [
    isAddressLoading,
    isServiceability,
    address,
    selectedAddress,
    countryDetails?.iso2,
  ]);

  useEffect(() => {
    // A guest's background GPS fix is provisional. Once saved addresses load
    // after login, restore the saved-address flow. Explicit customer choices,
    // including Use Current Location, never enter this branch.
    const owner = getAutoLocationOwner(fpi);
    if (
      !globalConfig?.auto_detect_location ||
      !isServiceability ||
      isAddressLoading ||
      !isLoggedIn ||
      isServiceabilityModalOpen ||
      owner.manual ||
      !ownsAutoLocation(owner, selectedAddress)
    )
      return;
    const saved =
      address.find((item) => item.is_default_address) ||
      address[address.length - 1];
    if (!saved?.id || !getLocationContext(saved, countryDetails)) return;
    const canApply = () => {
      const state = fpi.store?.getState?.();
      const current = fpi.getters.CUSTOM_VALUE?.(state) || {};
      return (
        !!fpi.getters.LOGGED_IN?.(state) &&
        !current.isServiceabilityModalOpen &&
        !owner.manual &&
        current.selectedAddress === selectedAddress &&
        current.countryDetails?.iso2 === countryDetails?.iso2 &&
        ownsAutoLocation(owner, current.selectedAddress)
      );
    };
    updatedSelectedAddress(saved, { source: "saved-default", canApply }).catch(
      () => {}
    );
  }, [
    fpi,
    globalConfig?.auto_detect_location,
    isServiceability,
    isAddressLoading,
    isLoggedIn,
    address,
    selectedAddress,
    countryDetails,
    isServiceabilityModalOpen,
  ]);

  return {
    isHeaderServiceability,
    isServiceability,
    isServiceabilityMandatory,
    isDeliveryPromise,
    countryDetails,
    deliveryPromise,
    isLoading: isAddressLoading,
    isServiceabilityModalOpen,
    selectedAddress,
    deliveryAddress: useMemo(
      () => getAddressStr(selectedAddress),
      [selectedAddress]
    ),
    openServiceabilityModal,
    closeServiceabilityModal,
    dismissServiceabilityModal,
    handleLocationUpdate,
    updatedSelectedAddress,
    clearSelectedAddress,
    resetDeliveryForCountrySwitch,
  };
};

export default useHyperlocal;
