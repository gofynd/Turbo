import { CART_DETAILS } from "../queries/cartQuery";
import { CHECKOUT_LANDING, FETCH_SHIPMENTS } from "../queries/checkoutQuery";
import { getDeliveryCustomerIdentity } from "./delivery-address-selection";

// SelectAddress and the delivery location have already been confirmed. These
// reads are independent; keep the shipment promise for the address controller
// to validate once the fresh cart totals are ready.
export const startConfirmedCheckoutRequests = (
  fpi,
  { cartId, addressId, buyNow = false }
) => {
  const identity = getDeliveryCustomerIdentity(fpi);
  const cartRequest = fpi.executeGQL(CART_DETAILS, {
    cartId,
    buyNow,
    includeAllItems: true,
    includeBreakup: true,
    includeCodCharges: true,
  });
  const promise = fpi.executeGQL(FETCH_SHIPMENTS, {
    addressId,
    id: cartId,
    buyNow,
  });
  // The cart can fail before the address controller consumes this promise.
  // Keep the original rejection available to that controller on success.
  promise.catch(() => {});
  return {
    cartRequest,
    shipmentRequest: { identity, cartId, addressId, buyNow, promise },
  };
};

// A guest cart can be replaced when it merges into the signed-in account.
// Resolve that account's active cart once instead of asking the user to retry
// selection with an obsolete guest cart ID. Buy-now carts stay explicit.
export const loadCheckoutConfirmation = async (
  fpi,
  { cartId, buyNow = false, addresses, isCurrent = () => true }
) => {
  const identity = getDeliveryCustomerIdentity(fpi);
  const verifiedAddresses = Array.isArray(addresses);
  const query = verifiedAddresses ? CART_DETAILS : CHECKOUT_LANDING;
  const load = (id) =>
    fpi.executeGQL(query, {
      [verifiedAddresses ? "cartId" : "id"]: id || undefined,
      buyNow,
      includeAllItems: true,
      includeBreakup: true,
      includeCodCharges: true,
    });
  const current = () =>
    isCurrent() && getDeliveryCustomerIdentity(fpi) === identity;
  let response;
  try {
    response = await load(cartId);
    if (response?.errors?.length || !response?.data?.cart)
      throw new Error("Unable to load checkout.");
  } catch (error) {
    if (!current()) return null;
    if (
      !cartId ||
      buyNow ||
      !verifiedAddresses ||
      !identity.startsWith("member:")
    )
      throw error;
    response = await load();
  }
  if (!current()) return null;
  if (
    response?.errors?.length ||
    !response?.data?.cart ||
    (!verifiedAddresses && !Array.isArray(response?.data?.addresses?.address))
  )
    throw new Error("Unable to load checkout.");
  return response.data.cart;
};
