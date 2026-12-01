import { useEffect, useState } from "react";
import { useGlobalStore } from "fdk-core/utils";
import { ADDRESS_LIST } from "../../queries/addressQuery";
import {
  getDeliveryCustomerIdentity,
  ownsDeliveryAddress,
} from "../delivery-address-selection";

const pendingChecks = new WeakMap();
const latestChecks = new WeakMap();
const verifiedAddresses = new WeakMap();

export const loadCustomerDeliveryAddresses = (
  fpi,
  { addressId, reuseVerified = false } = {}
) => {
  const identity = getDeliveryCustomerIdentity(fpi);
  if (identity === "guest") return Promise.resolve([]);
  if (identity === "member:") {
    const error = new Error("Customer details are still loading.");
    error.code = "ADDRESS_LOAD_FAILED";
    return Promise.reject(error);
  }
  const initialRead = reuseVerified && !addressId;
  const pending = pendingChecks.get(fpi);
  // Checkout and post-save verification must not join a header read that
  // started before the action. Other initial readers can share either kind.
  if (pending?.identity === identity && (initialRead || !pending.initialOnly))
    return pending.promise;
  const currentAddresses = fpi.getters.ADDRESS?.(
    fpi.store?.getState?.()
  )?.address;
  // Initial header reads can reuse a fresh verified list, including an empty
  // one, while it still matches the SDK store. Explicit refreshes stay fresh.
  // Checkout selection only reuses a result that contains its requested ID.
  const verified = verifiedAddresses.get(fpi);
  if (
    verified?.identity === identity &&
    Date.now() - verified.at < 30000 &&
    currentAddresses === verified.addresses &&
    (addressId
      ? ownsDeliveryAddress(verified.addresses, addressId)
      : initialRead)
  )
    return Promise.resolve(verified.addresses);
  const entry = {
    identity,
    initialOnly: initialRead,
    addressSnapshot: currentAddresses,
  };
  entry.promise = Promise.resolve()
    .then(() => fpi.executeGQL(ADDRESS_LIST, {}, { skipStoreUpdate: true }))
    .then((response) => {
      if (getDeliveryCustomerIdentity(fpi) !== identity) {
        const error = new Error("Customer changed while loading addresses.");
        error.code = "CUSTOMER_CHANGED";
        throw error;
      }
      const latest = latestChecks.get(fpi);
      if (latest !== entry) {
        if (latest?.identity === identity) return latest.promise;
        const error = new Error("Customer changed while loading addresses.");
        error.code = "CUSTOMER_CHANGED";
        throw error;
      }
      if (
        response?.errors?.length ||
        !Array.isArray(response?.data?.addresses?.address)
      ) {
        const error = new Error("Unable to load delivery addresses.");
        error.code = "ADDRESS_LOAD_FAILED";
        throw error;
      }
      const liveAddresses = fpi.getters.ADDRESS?.(
        fpi.store?.getState?.()
      )?.address;
      if (
        entry.initialOnly &&
        Array.isArray(liveAddresses) &&
        liveAddresses !== entry.addressSnapshot
      )
        // An independent address update completed during this initial read.
        // Revalidate instead of replacing that newer list with an old one.
        return loadCustomerDeliveryAddresses(fpi);
      // Publish only after checking the session. A late guest/account response
      // must not replace the next customer's address list in the SDK store.
      verifiedAddresses.set(fpi, {
        identity,
        at: Date.now(),
        addresses: response.data.addresses.address,
      });
      fpi.store?.dispatch?.({
        type: "address/setAddresses",
        payload: response.data.addresses,
      });
      return response.data.addresses.address;
    })
    .catch((error) => {
      if (
        error?.code === "CUSTOMER_CHANGED" ||
        error?.code === "ADDRESS_LOAD_FAILED"
      )
        throw error;
      const failure = new Error("Unable to load delivery addresses.");
      failure.code = "ADDRESS_LOAD_FAILED";
      throw failure;
    })
    .finally(() => {
      if (pendingChecks.get(fpi) === entry) pendingChecks.delete(fpi);
    });
  pendingChecks.set(fpi, entry);
  latestChecks.set(fpi, entry);
  return entry.promise;
};

export default function useDeliveryAddressOwnership(fpi, ids = []) {
  const loggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const user = useGlobalStore(fpi.getters.USER_DATA);
  const identity = loggedIn ? `member:${user?.user_id || ""}` : "guest";
  const idsKey = [...new Set(ids.filter(Boolean).map(String))].sort().join("|");
  const [attempt, setAttempt] = useState(0);
  const [check, setCheck] = useState(null);
  // A URL change between addresses already verified for this account must not
  // unmount checkout and restart every request. Unknown IDs still need a check.
  const sameCustomer = check?.fpi === fpi && check?.identity === identity;
  const verified = verifiedAddresses.get(fpi);
  const addresses =
    verified?.identity === identity ? verified.addresses : check?.addresses;
  const current =
    sameCustomer &&
    (check.idsKey === idsKey ||
      (!check.failed &&
        ids.filter(Boolean).every((id) => ownsDeliveryAddress(addresses, id))));
  useEffect(() => {
    if (identity === "guest" || identity === "member:") return undefined;
    if (current) return undefined;
    let active = true;
    loadCustomerDeliveryAddresses(fpi)
      .then((addresses) => {
        if (active)
          setCheck({ fpi, identity, idsKey, addresses, failed: false });
      })
      .catch(() => {
        if (active && getDeliveryCustomerIdentity(fpi) === identity)
          setCheck({ fpi, identity, idsKey, addresses: [], failed: true });
      });
    return () => {
      active = false;
    };
  }, [fpi, identity, idsKey, attempt, current]);
  return {
    identity,
    pending: identity !== "guest" && !current,
    hasChecked: sameCustomer && !check.failed,
    failed: identity !== "guest" && current && check.failed,
    addresses: current ? addresses : [],
    retry: () => {
      setCheck(null);
      setAttempt((value) => value + 1);
    },
  };
}
