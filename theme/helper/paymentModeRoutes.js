import { isRunningOnClient } from "./utils";

const DUPLICATE_PAYMENT_MODE_ROUTES_WINDOW_MS = 1000;
const LAST_PAYMENT_MODE_ROUTES_REQUEST_KEY = "__lastPaymentModeRoutesRequest";

export function shouldSkipDuplicatePaymentModeRoutesRequest(payload) {
  if (!isRunningOnClient()) {
    return false;
  }

  const requestKey = JSON.stringify(payload);
  const now = Date.now();
  const lastRequest = window[LAST_PAYMENT_MODE_ROUTES_REQUEST_KEY];

  if (
    lastRequest?.key === requestKey &&
    now - lastRequest.requestedAt < DUPLICATE_PAYMENT_MODE_ROUTES_WINDOW_MS
  ) {
    return true;
  }

  window[LAST_PAYMENT_MODE_ROUTES_REQUEST_KEY] = {
    key: requestKey,
    requestedAt: now,
  };

  return false;
}
