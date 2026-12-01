import { getDeliveryCustomerIdentity } from "./delivery-address-selection";

// Navigation origin alone does not prove that SelectAddress succeeded.
export const getCheckoutAddressState = (
  fpi,
  { cartId, addressId, buyNow = false, confirmed = false }
) => ({
  autoNaviagtedFromCart: true,
  addrId: addressId,
  ...(confirmed
    ? {
        confirmedCartAddress: {
          identity: getDeliveryCustomerIdentity(fpi),
          cartId: String(cartId),
          addressId: String(addressId),
          buyNow: !!buyNow,
        },
      }
    : {}),
});

export const isCheckoutAddressConfirmed = (
  fpi,
  state,
  { cartId, addressId, buyNow = false }
) => {
  const confirmed = state?.confirmedCartAddress;
  return !!(
    confirmed &&
    confirmed.identity === getDeliveryCustomerIdentity(fpi) &&
    confirmed.cartId === String(cartId) &&
    confirmed.addressId === String(addressId) &&
    confirmed.buyNow === !!buyNow
  );
};
