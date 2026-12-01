import { useEffect, useRef, useState } from "react";
import { useGlobalStore } from "fdk-core/utils";
import { useLocation } from "react-router-dom";
import { getLocationContext, reverseGeocode } from "./delivery-location";
import { resolveMapServiceabilityFields } from "./header-location-resolve";
import { getAutoLocationOwner } from "./auto-location-state";
import {
  isAutoLocationRoute,
  createAutoLocationController,
} from "./auto-location-controller";

const controllers = new WeakMap();
const detecting = new Set(["checking", "locating", "resolving"]);
const manualRequired = new Set([
  "permission_denied",
  "permission_required",
  "unsupported",
  "position_timeout",
  "position_unavailable",
  "location_unavailable",
  "low_accuracy",
]);

export const useAutoDetectLocation = ({
  fpi,
  globalConfig,
  isLoading,
  updatedSelectedAddress,
}) => {
  const custom = useGlobalStore(fpi.getters.CUSTOM_VALUE) || {};
  const addresses = useGlobalStore(fpi.getters.ADDRESS) || {};
  const loggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const location = useLocation();
  const enabled = !!(
    globalConfig?.auto_detect_location &&
    globalConfig?.is_serviceability &&
    globalConfig?.map_api_key
  );
  const requestPermissionOnVisit =
    !!globalConfig?.auto_request_location_permission;
  const [status, setStatus] = useState(enabled ? "checking" : "disabled");
  const latest = useRef();
  latest.current = {
    custom,
    addresses,
    loggedIn,
    pathname: location.pathname,
    enabled,
    requestPermissionOnVisit,
    isLoading,
    mapApiKey: globalConfig?.map_api_key,
    updatedSelectedAddress,
  };
  const entryRef = useRef(null);
  const previouslyEnabled = useRef(false);
  const previouslyRequestedPermission = useRef(false);
  const justEnabled = enabled && !previouslyEnabled.current;
  const justEnabledPermissionRequest =
    enabled &&
    requestPermissionOnVisit &&
    !previouslyRequestedPermission.current;

  useEffect(() => {
    // Enabling detection in the editor should not leave it blocked by the
    // automatic mandatory prompt from the preceding disabled configuration.
    previouslyEnabled.current = enabled;
    previouslyRequestedPermission.current = requestPermissionOnVisit;
    if (
      (!justEnabled && !justEnabledPermissionRequest) ||
      !isAutoLocationRoute(location.pathname)
    )
      return;
    const live = fpi.getters.CUSTOM_VALUE?.(fpi.store?.getState?.()) || custom;
    if (
      live.isServiceabilityModalOpen &&
      live.serviceabilityModalSource === "mandatory" &&
      !live.selectedAddress &&
      !getAutoLocationOwner(fpi).manual
    ) {
      fpi.custom.setValue("isServiceabilityModalOpen", false);
      fpi.custom.setValue("serviceabilityModalSource", null);
    }
  }, [enabled, requestPermissionOnVisit, fpi, location.pathname]);

  useEffect(() => {
    if (typeof window === "undefined") return undefined;
    let entry = controllers.get(fpi);
    if (!entry) {
      const listeners = new Set();
      let reader = latest;
      const snapshot = () => {
        const config = reader.current;
        const state = fpi.store?.getState?.();
        const liveCustom = fpi.getters.CUSTOM_VALUE?.(state) || config.custom;
        const liveAddresses = fpi.getters.ADDRESS?.(state) || config.addresses;
        const liveLoggedIn = fpi.getters.LOGGED_IN?.(state) ?? config.loggedIn;
        return {
          enabled: config.enabled,
          requestPermissionOnVisit: config.requestPermissionOnVisit,
          ready:
            !config.isLoading &&
            !!liveCustom.countryDetails?.iso2 &&
            !!liveCustom.countryDetails?.fields?.serviceability_fields?.length,
          pathname: config.pathname,
          selectedAddress: liveCustom.selectedAddress,
          countryIsoCode: liveCustom.countryDetails?.iso2,
          locationDismissed:
            !liveCustom.selectedAddress &&
            !!liveCustom.serviceabilityModalDismissed,
          modalOpen: !!(
            liveCustom.isServiceabilityModalOpen ||
            liveCustom.isI18ModalOpen ||
            liveCustom.cartDeliveryModalIntent
          ),
          loggedIn: !!liveLoggedIn,
          addressesReady:
            !liveAddresses.loading && Array.isArray(liveAddresses.address),
          hasSavedAddresses:
            Array.isArray(liveAddresses.address) &&
            liveAddresses.address.length > 0,
        };
      };
      entry = {
        listeners,
        status: "disabled",
        setReader: (ref) => {
          reader = ref;
        },
        controller: createAutoLocationController({
          getSnapshot: snapshot,
          owner: getAutoLocationOwner(fpi),
          geolocation: window.navigator?.geolocation,
          permissions: window.navigator?.permissions,
          document: window.document,
          reverseGeocode: async (lat, lng, signal) => {
            const geocoded = await reverseGeocode(
              lat,
              lng,
              reader.current.mapApiKey,
              signal
            );
            const state = fpi.store?.getState?.();
            const country = (
              fpi.getters.CUSTOM_VALUE?.(state) || reader.current.custom
            ).countryDetails;
            // Google's town (e.g. Salmiya) is not always Fynd's city (Hawalli).
            const address = await resolveMapServiceabilityFields(
              fpi,
              geocoded,
              country
            );
            if (!getLocationContext(address, country))
              throw new Error(
                "Current location does not have a valid delivery address in the selected country."
              );
            return address;
          },
          applyAddress: (address, canApply) =>
            reader.current.updatedSelectedAddress(address, {
              source: "auto",
              canApply,
            }),
          onStatus: (value) => {
            entry.status = value;
            fpi.custom.setValue("autoLocationStatus", value);
            if (manualRequired.has(value))
              fpi.custom.setValue("autoLocationError", value);
            else if (["active", "manual", "disabled"].includes(value))
              fpi.custom.setValue("autoLocationError", null);
            listeners.forEach((listener) => listener(value));
          },
        }),
      };
      controllers.set(fpi, entry);
    }
    entry.setReader(latest);
    entry.listeners.add(setStatus);
    entryRef.current = entry;
    setStatus(entry.status);
    entry.controller.update();
    return () => {
      entry.listeners.delete(setStatus);
      entryRef.current = null;
      if (!entry.listeners.size) {
        entry.controller.dispose();
        controllers.delete(fpi);
      }
    };
  }, [fpi]);

  useEffect(() => {
    entryRef.current?.setReader(latest);
    entryRef.current?.controller.update();
  }, [
    enabled,
    requestPermissionOnVisit,
    isLoading,
    location.pathname,
    custom.selectedAddress,
    custom.countryDetails,
    custom.isServiceabilityModalOpen,
    custom.serviceabilityModalDismissed,
    custom.isI18ModalOpen,
    custom.cartDeliveryModalIntent,
    custom.autoLocationStatus,
    addresses,
    loggedIn,
  ]);

  const canStart =
    enabled &&
    !isLoading &&
    !custom.selectedAddress &&
    !getAutoLocationOwner(fpi).manual &&
    !custom.isServiceabilityModalOpen &&
    !custom.serviceabilityModalDismissed &&
    !custom.isI18ModalOpen &&
    (!loggedIn ||
      !Array.isArray(addresses.address) ||
      !addresses.address.length) &&
    isAutoLocationRoute(location.pathname) &&
    typeof document !== "undefined" &&
    document.visibilityState === "visible";
  return {
    isDetecting:
      enabled &&
      !custom.selectedAddress &&
      !custom.serviceabilityModalDismissed &&
      (detecting.has(status) ||
        (canStart &&
          (justEnabled ||
            justEnabledPermissionRequest ||
            ["paused", "disabled"].includes(status)))),
    needsManualSelection: enabled && manualRequired.has(status),
  };
};
