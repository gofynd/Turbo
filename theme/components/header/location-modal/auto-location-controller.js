import { ownsAutoLocation } from "./auto-location-state";

export const AUTO_LOCATION_DISTANCE_METRES = 500;
export const AUTO_LOCATION_MAX_ACCURACY_METRES = 200;
export const AUTO_LOCATION_MIN_INTERVAL_MS = 60000;

export const distanceInMetres = (a, b) => {
  const radians = (value) => (value * Math.PI) / 180;
  const latitude = radians(b.lat - a.lat);
  const longitude = radians(b.lng - a.lng);
  const haversine =
    Math.sin(latitude / 2) ** 2 +
    Math.cos(radians(a.lat)) *
      Math.cos(radians(b.lat)) *
      Math.sin(longitude / 2) ** 2;
  return 6371000 * 2 * Math.asin(Math.sqrt(Math.min(1, haversine)));
};

// Includes locale prefixes and all cart, checkout, payment and order-history
// routes. Movement must never change a shipping address during purchase.
export const isAutoLocationRoute = (pathname) =>
  !/(^|\/)(cart|checkout|payment|order-status|order-tracking)(\/|$)/.test(
    pathname
  ) && !/(^|\/)profile\/orders(\/|$)/.test(pathname);

export const createAutoLocationController = ({
  getSnapshot,
  owner,
  geolocation,
  permissions,
  document: doc,
  reverseGeocode,
  applyAddress,
  onStatus,
  now = Date.now,
  schedule = setTimeout,
  unschedule = clearTimeout,
}) => {
  let disposed = false;
  let permission = null;
  let querying = false;
  let permissionError = false;
  let permissionDenied = false;
  let permissionPromptAttempted = false;
  let permissionPromptPending = false;
  let initialPositionTimer = null;
  let watchFailed = false;
  let watchId = null;
  let generation = 0;
  let request = null;
  let pendingFix = null;
  let timer = null;
  let accuracyTimer = null;
  let lastAttempt = -Infinity;
  let addressWaitTimer = null;
  let addressWaitExpired = false;
  // Publish the first evaluated status too, including when runtime settings
  // disable detection. Otherwise a fresh page has no observable status.
  let status = null;
  const emit = (next) => {
    if (status !== next) {
      status = next;
      onStatus(next);
    }
  };
  const snapshotAllowsTracking = () => {
    const state = getSnapshot();
    return (
      !disposed &&
      state.enabled &&
      state.ready &&
      doc?.visibilityState === "visible" &&
      isAutoLocationRoute(state.pathname) &&
      !state.modalOpen &&
      !state.locationDismissed &&
      !owner.manual &&
      (!state.selectedAddress ||
        ownsAutoLocation(owner, state.selectedAddress)) &&
      (!state.loggedIn || (state.addressesReady && !state.hasSavedAddresses))
    );
  };
  const clearInitialPositionTimer = () => {
    if (initialPositionTimer !== null) unschedule(initialPositionTimer);
    initialPositionTimer = null;
  };
  const stopWatch = () => {
    generation += 1;
    if (watchId !== null) geolocation?.clearWatch(watchId);
    watchId = null;
    request?.abort();
    request = null;
    pendingFix = null;
    if (timer !== null) unschedule(timer);
    timer = null;
    if (accuracyTimer !== null) unschedule(accuracyTimer);
    accuracyTimer = null;
    permissionPromptPending = false;
    clearInitialPositionTimer();
  };
  const setError = (error) => {
    clearInitialPositionTimer();
    if (error?.code === 1) {
      permissionDenied = true;
      stopWatch();
      emit("permission_denied");
    } else {
      emit(error?.code === 3 ? "position_timeout" : "position_unavailable");
    }
  };
  const processFix = async (position) => {
    if (!snapshotAllowsTracking() || permission?.state !== "granted") return;
    const { latitude, longitude, accuracy } = position?.coords || {};
    if (
      ![latitude, longitude, accuracy].every(Number.isFinite) ||
      accuracy < 0 ||
      accuracy > AUTO_LOCATION_MAX_ACCURACY_METRES ||
      Math.abs(latitude) > 90 ||
      Math.abs(longitude) > 180
    ) {
      // Network fixes often precede GPS. Keep watching before offering manual
      // entry; a coarse fix must never become the selected delivery location.
      if (accuracyTimer === null && status !== "low_accuracy") {
        const token = generation;
        accuracyTimer = schedule(() => {
          accuracyTimer = null;
          if (token === generation && snapshotAllowsTracking())
            emit("low_accuracy");
        }, 15000);
      }
      return;
    }
    if (
      !Number.isFinite(position.timestamp) ||
      now() - position.timestamp > 30000 ||
      position.timestamp > now() + 5000
    )
      return;
    clearInitialPositionTimer();
    if (accuracyTimer !== null) unschedule(accuracyTimer);
    accuracyTimer = null;
    const fix = { lat: latitude, lng: longitude };
    const state = getSnapshot();
    const baseline = ownsAutoLocation(owner, state.selectedAddress)
      ? owner.marker
      : null;
    if (
      baseline &&
      distanceInMetres(baseline, fix) < AUTO_LOCATION_DISTANCE_METRES
    )
      return;
    const lastUpdate = Math.max(lastAttempt, baseline?.at ?? -Infinity);
    const remaining = AUTO_LOCATION_MIN_INTERVAL_MS - (now() - lastUpdate);
    if (request || remaining > 0) {
      pendingFix = position;
      if (!request && timer === null)
        timer = schedule(() => {
          timer = null;
          const latest = pendingFix;
          pendingFix = null;
          if (
            !latest ||
            !snapshotAllowsTracking() ||
            permission?.state !== "granted"
          )
            return;
          if (
            now() - latest.timestamp > 30000 &&
            geolocation.getCurrentPosition
          ) {
            const refreshToken = generation;
            geolocation.getCurrentPosition(
              (position) => {
                if (refreshToken === generation) processFix(position);
              },
              (error) => {
                if (refreshToken === generation) setError(error);
              },
              { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }
            );
          } else processFix(latest);
        }, remaining);
      return;
    }
    const token = generation;
    const { revision } = owner;
    const selection = state.selectedAddress;
    const country = state.countryIsoCode;
    const valid = () =>
      token === generation &&
      revision === owner.revision &&
      snapshotAllowsTracking() &&
      permission?.state === "granted" &&
      getSnapshot().selectedAddress === selection &&
      getSnapshot().countryIsoCode === country;
    const abortController = new AbortController();
    request = abortController;
    lastAttempt = now();
    emit("resolving");
    try {
      const address = await reverseGeocode(
        fix.lat,
        fix.lng,
        abortController.signal
      );
      if (!valid()) return;
      const response = await applyAddress(address, valid);
      if (response && token === generation && revision === owner.revision)
        emit("active");
    } catch (error) {
      if (
        token === generation &&
        revision === owner.revision &&
        error?.name !== "AbortError"
      )
        emit("location_unavailable");
    } finally {
      if (request === abortController) request = null;
      if (token === generation) {
        const latest = pendingFix;
        pendingFix = null;
        if (latest) processFix(latest);
      }
    }
  };
  const update = async () => {
    if (disposed) return;
    const state = getSnapshot();
    const waitingForInitialization =
      state.enabled &&
      (!state.ready || (state.loggedIn && !state.addressesReady)) &&
      !state.selectedAddress &&
      !owner.manual &&
      !state.modalOpen &&
      !state.locationDismissed &&
      doc?.visibilityState === "visible" &&
      isAutoLocationRoute(state.pathname);
    if (waitingForInitialization) {
      stopWatch();
      if (addressWaitExpired) {
        emit("location_unavailable");
        return;
      }
      if (addressWaitTimer === null)
        addressWaitTimer = schedule(() => {
          addressWaitTimer = null;
          addressWaitExpired = true;
          update();
        }, 15000);
      emit("checking");
      return;
    }
    if (addressWaitTimer !== null) unschedule(addressWaitTimer);
    addressWaitTimer = null;
    addressWaitExpired = false;
    if (!snapshotAllowsTracking()) {
      stopWatch();
      if (!state.enabled) emit("disabled");
      else if (state.selectedAddress || owner.manual || state.hasSavedAddresses)
        emit("manual");
      else emit("paused");
      return;
    }
    if (!geolocation || !permissions?.query) {
      stopWatch();
      emit("unsupported");
      return;
    }
    if (!permission) {
      if (querying) return;
      if (permissionError) {
        emit("unsupported");
        return;
      }
      querying = true;
      emit("checking");
      try {
        const result = await permissions.query({ name: "geolocation" });
        if (disposed) return;
        permission = result;
        permission.addEventListener?.("change", onPermissionChange);
      } catch {
        if (!disposed) {
          permissionError = true;
          emit("unsupported");
        }
        return;
      } finally {
        querying = false;
      }
      update();
      return;
    }
    const canRequestPermission =
      permission.state === "prompt" &&
      state.requestPermissionOnVisit &&
      !state.selectedAddress &&
      (!permissionPromptAttempted || permissionPromptPending);
    if (
      permissionDenied ||
      (permission.state !== "granted" && !canRequestPermission)
    ) {
      stopWatch();
      emit(
        permissionDenied || permission.state === "denied"
          ? "permission_denied"
          : "permission_required"
      );
      return;
    }
    if (permission.state === "granted") {
      permissionPromptPending = false;
    }
    if (watchFailed) {
      emit("position_unavailable");
      return;
    }
    if (watchId !== null) return;
    if (canRequestPermission) {
      permissionPromptAttempted = true;
      permissionPromptPending = true;
    }
    if (!state.selectedAddress) {
      const token = generation;
      // Native timeouts exclude permission waits. Bound initial header loading
      // even when permission reports granted but no position callback arrives.
      initialPositionTimer = schedule(() => {
        initialPositionTimer = null;
        if (
          token !== generation ||
          !snapshotAllowsTracking() ||
          getSnapshot().selectedAddress
        )
          return;
        if (permission.state === "prompt") {
          stopWatch();
          emit("permission_required");
        } else {
          // Keep an allowed watch available for a late fix. Manual selection
          // and purchase-route guards still invalidate it through stopWatch.
          emit("position_timeout");
        }
      }, 15000);
    }
    // A restored/resumed automatic location is already usable. Nearby fixes
    // are intentionally ignored, so they cannot finish a new locating state.
    emit(
      ownsAutoLocation(owner, state.selectedAddress) ? "active" : "locating"
    );
    try {
      const watchToken = generation;
      watchId = geolocation.watchPosition(
        (position) => {
          if (watchToken === generation) processFix(position);
        },
        (error) => {
          if (watchToken === generation && snapshotAllowsTracking())
            setError(error);
        },
        {
          enableHighAccuracy: true,
          maximumAge: 0,
          timeout: 15000,
        }
      );
    } catch {
      clearInitialPositionTimer();
      watchFailed = true;
      emit("position_unavailable");
    }
  };
  const onPermissionChange = () => {
    permissionDenied = false;
    watchFailed = false;
    update();
  };
  const onVisibility = () => {
    if (doc?.visibilityState === "visible") watchFailed = false;
    update();
  };
  doc?.addEventListener("visibilitychange", onVisibility);
  return {
    update,
    dispose() {
      disposed = true;
      stopWatch();
      if (addressWaitTimer !== null) unschedule(addressWaitTimer);
      permission?.removeEventListener?.("change", onPermissionChange);
      doc?.removeEventListener("visibilitychange", onVisibility);
    },
  };
};
