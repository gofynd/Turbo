import React, {
  useState,
  useEffect,
  useMemo,
  useCallback,
  useRef,
} from "react";
import { useSearchParams, useLocation } from "react-router-dom";
import {
  useGlobalStore,
  useNavigate,
  useGlobalTranslation,
} from "fdk-core/utils";
import { CART_DETAILS } from "../../queries/cartQuery";
import { LOCALITY } from "../../queries/localityQuery";
import { SELECT_ADDRESS } from "../../queries/checkoutQuery";
import {
  useAddress,
  useSnackbar,
  useAddressFormSchema,
  usePincodeInput,
  useGoogleMapConfig,
  useThemeFeature,
  useLocalStorage,
} from "../../helper/hooks";
import useInternational from "../../components/header/useInternational";
import useHyperlocal from "../../components/header/location-modal/useHyperlocal";
import {
  capitalize,
  getAddressStr,
  translateDynamicLabel,
  validateCheckoutQuantity,
} from "../../helper/utils";

import {
  needsDeliveryAddress,
  getEffectiveDeliveryAddress,
  readDeliveryAddress,
  getDeliverySelectionKey,
  getNewAddressFormSeed,
  getNewAddressLocationDraft,
  getDeliveryDraftContact,
  readLocationDetails,
  getDeliveryCustomerIdentity,
  ownsDeliveryAddress,
  clearDeliveryAddressId,
} from "../../helper/delivery-address-selection";
import { loadCustomerDeliveryAddresses } from "../../helper/hooks/useDeliveryAddressOwnership";
import {
  getAddressCountryIso,
  getAddressCountryOptions,
  findAddressCountry,
  hasRequiredAddressLocation,
  isSavedAddressComplete,
  isDeliveryLocationInCountry,
} from "../../helper/address-country";
import {
  getHeaderCountrySwitch,
  getCartAddressIdForCountry,
} from "../../helper/header-country-switch";

export const CART_DELIVERY_MODAL_INTENT_KEY = "cartDeliveryModalIntent";

function pushCartDeliveryModalIntent(fpi, action, extras = {}) {
  fpi.custom.setValue(CART_DELIVERY_MODAL_INTENT_KEY, {
    id: Date.now(),
    action,
    ...extras,
  });
}

function sanitizeAddressPayload(formValues = {}) {
  const payload = { ...formValues };

  if (
    payload?.geo_location?.latitude === "" &&
    payload?.geo_location?.longitude === ""
  ) {
    delete payload.geo_location;
  }

  Object.keys(payload).forEach((k) => {
    if (payload[k] === undefined) delete payload[k];
  });

  if (
    payload.country &&
    typeof payload.country === "object" &&
    payload.country !== null
  ) {
    payload.country =
      payload.country.display_name ||
      payload.country.name ||
      payload.country.iso2 ||
      String(payload.country);
  }

  if (
    typeof payload?.phone === "object" &&
    payload?.phone?.mobile &&
    payload?.phone?.countryCode
  ) {
    // Clean countryCode by removing all plus signs, then add a single plus
    const cleanCountryCode =
      payload.phone.countryCode?.replace(/\+/g, "") || "";
    payload.country_phone_code = cleanCountryCode ? `+${cleanCountryCode}` : "";
    payload.phone = payload.phone.mobile;
  }

  return payload;
}

function hasAddressMobileNumber(addr) {
  const phone = addr?.phone ?? addr?.mobile ?? addr?.mobile_number;
  const mobile =
    phone && typeof phone === "object"
      ? (phone.mobile ?? phone.phone ?? "")
      : phone;
  return Boolean(String(mobile || "").trim());
}

function hasSelectedAddressDetails(addr) {
  return Boolean(
    addr?.id ||
    addr?.address ||
    addr?.area ||
    addr?.city ||
    addr?.state ||
    addr?.name ||
    addr?.landmark
  );
}

/**
 * Split cart page: pass `isDeliveryModalHost: true` only for the section that
 * renders `delivery_header` / `DeliveryLocation`. The other section posts modal
 * intents via {@link CART_DELIVERY_MODAL_INTENT_KEY} on `fpi.custom`.
 */
const useCartDeliveryLocation = ({
  fpi,
  isDeliveryModalHost = true,
  onAddressApplied = () => {},
  continueAddressFlowAfterLocation = false,
}) => {
  const { t } = useGlobalTranslation("translation");
  const [searchParams] = useSearchParams();
  const routerLocation = useLocation();
  const navigate = useNavigate();
  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS);
  const pincodeDetails = useGlobalStore(fpi?.getters?.PINCODE_DETAILS);
  const isLoggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const CART = useGlobalStore(fpi.getters.CART);
  const { selectedAddress } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE);
  const customValues = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};
  const userDetails = useGlobalStore(fpi.getters.USER_DATA);

  const { cart_items } = CART || {};
  const [selectedAddressId, setSelectedAddressId] = useState("");
  const [isPincodeModalOpen, setIsPincodeModalOpen] = useState(false);
  // Get restored address from localStorage as fallback
  const [storedRestoredAddress] = useLocalStorage("selectedAddress", null);
  // This value is read once on mount. The header (minicart) instance outlives
  // a header country switch, after which that copy belongs to the previous
  // country; the switch cleared storage, so it must not be used.
  const restoredAddress = getHeaderCountrySwitch(fpi)
    ? null
    : storedRestoredAddress;

  const [isAddressModalOpen, setIsAddressModalOpen] = useState(false);
  const [isAddAddressModalOpen, setIsAddAddressModalOpen] = useState(false);
  const [isGuestCheckoutInitiated, setIsGuestCheckoutInitiated] =
    useState(false);
  const wasGlobalLocationModalOpen = useRef(false);
  const previousGuestPincodeRef = useRef("");
  const lastProcessedModalIntentIdRef = useRef(0);
  const pendingGuestAddressFormOpenRef = useRef(false);
  const pendingLoggedInAddressModalOpenRef = useRef(false);
  const [error, setError] = useState(null);
  const [addrError, setAddrError] = useState(null);
  const [isNewAddress, setIsNewAddress] = useState(true);
  const [hasAutoAppliedAddress, setHasAutoAppliedAddress] = useState(false);
  const hasPincodeMatchedRef = useRef(false);
  const lastMatchedPincodeRef = useRef("");
  const isUserSelectingAddressRef = useRef(false);
  const {
    fetchAddresses,
    allAddress = [],
    defaultAddress,
    otherAddresses = [],
    addAddress: addAddressMutation,
    updateAddress: updateAddressMutation,
    removeAddress: removeAddressMutation,
    isLoading: isAddressLoading,
  } = useAddress({ fpi });
  const { isServiceability } = useThemeFeature({ fpi });
  const { isHeaderMap, isCheckoutMap, mapApiKey } = useGoogleMapConfig({ fpi });
  const { showSnackbar } = useSnackbar();

  const buyNow = JSON.parse(searchParams?.get("buy_now") || "false");

  useEffect(() => {
    const q = new URLSearchParams(routerLocation.search || "");
    const err = q.get("checkout_error");
    if (!err) return;
    const onCart =
      routerLocation.pathname === "/cart/bag" ||
      routerLocation.pathname === "/cart/bag/";
    if (!onCart) return;
    const messages = {
      missing_address:
        t("resource.cart.select_address_to_checkout") ||
        "Choose a full delivery address on the cart page before checkout.",
      address_invalid:
        t("resource.cart.checkout_address_invalid") ||
        "Your delivery address could not be used for checkout. Please fix it on the cart page.",
    };
    showSnackbar(messages[err] || messages.address_invalid, "error");
    q.delete("checkout_error");
    const next = q.toString();
    navigate(
      {
        pathname: routerLocation.pathname,
        search: next ? `?${next}` : "",
      },
      { replace: true }
    );
  }, [
    routerLocation.pathname,
    routerLocation.search,
    navigate,
    showSnackbar,
    t,
  ]);

  const otherModePromptedForCartId = useRef(null);
  const lastGuestCartAreaSyncKey = useRef("");

  useEffect(() => {
    const onCart =
      routerLocation.pathname === "/cart/bag" ||
      routerLocation.pathname === "/cart/bag/";
    if (!onCart || !isLoggedIn || !cart_items?.id) return;
    if (cart_items.checkout_mode !== "other") return;
    if (cart_items.address_id) {
      otherModePromptedForCartId.current = null;
      return;
    }
    if (otherModePromptedForCartId.current === cart_items.id) return;
    otherModePromptedForCartId.current = cart_items.id;
    if (!isDeliveryModalHost) {
      pushCartDeliveryModalIntent(fpi, "OPEN_ADDRESS_MODAL");
    } else {
      setIsAddressModalOpen(true);
    }
  }, [
    routerLocation.pathname,
    isLoggedIn,
    cart_items?.id,
    cart_items?.checkout_mode,
    cart_items?.address_id,
    isDeliveryModalHost,
    fpi,
  ]);

  useEffect(() => {
    if (isLoggedIn) return;
    const onCart =
      routerLocation.pathname === "/cart/bag" ||
      routerLocation.pathname === "/cart/bag/";
    if (!onCart || !cart_items?.id) return;

    const pc = (
      selectedAddress?.area_code ||
      selectedAddress?.pincode ||
      restoredAddress?.area_code ||
      restoredAddress?.pincode ||
      (pincodeDetails?.locality === "pincode" ? pincodeDetails.localityValue : "") ||
      locationDetails?.pincode ||
      ""
    )
      .toString()
      .trim();

    if (!pc) return;

    const key = `${cart_items.id}:${pc}`;
    if (lastGuestCartAreaSyncKey.current === key) return;
    lastGuestCartAreaSyncKey.current = key;

    fpi.executeGQL(CART_DETAILS, {
      buyNow,
      includeAllItems: true,
      includeCodCharges: true,
      includeBreakup: true,
      areaCode: pc,
    });
  }, [
    isLoggedIn,
    routerLocation.pathname,
    cart_items?.id,
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    restoredAddress?.area_code,
    restoredAddress?.pincode,
    pincodeDetails?.localityValue,
    pincodeDetails?.locality,
    locationDetails?.pincode,
    buyNow,
    fpi,
  ]);

  useEffect(() => {
    if (isLoggedIn && !allAddress?.length && !isAddressLoading) {
      fetchAddresses().catch(() => {
        // Handle address fetch errors gracefully
        // Error is handled by the address hook, no need to show to user
      });
    }
  }, [isLoggedIn, allAddress?.length, isAddressLoading]);

  const {
    isInternational,
    countryCurrencies,
    countryDetails,
    currentCountry,
    deliveryLocation: deliveryLocationInfo,
    isServiceabilityPincodeOnly,
    fetchCountrieDetails,
    setI18nDetails,
  } = useInternational({
    fpi,
  });

  function isGuestSelectedAddressReadyForCheckout(address) {
    return isSavedAddressComplete(address, countryDetails);
  }

  // Conditionally exclude phone from user data when international shipping is enabled
  // Must be after useInternational hook to access isInternational
  const userDataForForm = useMemo(() => {
    if (isInternational && userDetails?.phone_numbers) {
      const { phone_numbers, ...rest } = userDetails;
      return rest;
    }
    return userDetails;
  }, [userDetails, isInternational]);
  const { updatedSelectedAddress, clearSelectedAddress } = useHyperlocal(fpi);

  useEffect(() => {
    // Wait for addresses to finish loading before syncing
    if (isAddressLoading) {
      return;
    }

    if (isAddressModalOpen || isUserSelectingAddressRef.current) {
      return;
    }

    // Skip Google-selected addresses (they have geo_location but no id)
    const isGoogleSelectedAddress =
      selectedAddress?.geo_location && !selectedAddress?.id;
    if (isGoogleSelectedAddress) {
      setSelectedAddressId("");
      return;
    }

    // Only sync if we have a selected address in global store with an id
    if (selectedAddress?.id && allAddress?.length > 0) {
      const addressExists = allAddress.some(
        (addr) => addr?.id === selectedAddress.id
      );
      if (addressExists && selectedAddressId !== selectedAddress.id) {
        setSelectedAddressId(selectedAddress.id);
      }
    }
  }, [
    selectedAddress?.id,
    selectedAddress?.geo_location,
    allAddress,
    selectedAddressId,
    isAddressLoading,
    isAddressModalOpen,
  ]);

  useEffect(() => {
    if (isAddressLoading) {
      return;
    }

    if (selectedAddress?.id) {
      return;
    }

    const isGoogleSelectedAddress =
      selectedAddress?.geo_location && !selectedAddress?.id;
    if (isGoogleSelectedAddress) {
      return;
    }

    // After a header country switch, only preselect an address in that country.
    const switchedCountryIso = getHeaderCountrySwitch(fpi);
    const isPreselectable = (addr) =>
      !switchedCountryIso || getAddressCountryIso(addr) === switchedCountryIso;
    if (switchedCountryIso) {
      const countryAddress =
        (isPreselectable(defaultAddress) && defaultAddress) ||
        otherAddresses?.find(isPreselectable);
      if (countryAddress?.id && !selectedAddressId)
        setSelectedAddressId(countryAddress.id);
    } else if (defaultAddress?.id && !selectedAddressId) {
      setSelectedAddressId(defaultAddress.id);
    } else if (otherAddresses?.length && !selectedAddressId) {
      setSelectedAddressId(otherAddresses?.[0]?.id);
    }
  }, [
    allAddress,
    selectedAddress?.id,
    selectedAddress?.geo_location,
    selectedAddressId,
    isAddressLoading,
    defaultAddress?.id,
    otherAddresses,
  ]);

  // Account ownership is checked against a fresh list below. A cached guest
  // or member list must not clear the entered address while login is settling.

  const [selectedCountry, setSelectedCountry] = useState(currentCountry);
  const [addressFormItem, setAddressFormItem] = useState(null);
  const [editingAddressId, setEditingAddressId] = useState(null);
  const isEditing = Boolean(editingAddressId);
  const [countrySearchText, setCountrySearchText] = useState("");
  // Track country details for the address being edited
  const [editingAddressCountryDetails, setEditingAddressCountryDetails] =
    useState(null);

  // Track if we're in the middle of a user-initiated country change
  const isUserChangingCountry = useRef(false);
  const timeoutRef = useRef(null);
  const countryChangeRequest = useRef(0);

  useEffect(() => {
    // Only sync selectedCountry with currentCountry if user is not actively changing country
    // This prevents the reset loop when user changes country in address form
    if (currentCountry && !isUserChangingCountry.current) {
      setSelectedCountry(currentCountry);
    }
  }, [currentCountry]);

  useEffect(() => {
    return () => {
      countryChangeRequest.current += 1;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  // Determine which country details to use: address country when editing, header country otherwise
  const countryDetailsForSchema = useMemo(() => {
    return editingAddressCountryDetails || countryDetails;
  }, [editingAddressCountryDetails, countryDetails]);

  const { formSchema, defaultAddressItem: schemaDefaultAddressItem } =
    useAddressFormSchema({
      fpi,
      countryCode: countryDetailsForSchema?.phone_code,
      countryIso: countryDetailsForSchema?.iso2,
      addressTemplate:
        countryDetailsForSchema?.fields?.address_template?.checkout_form,
      addressFields: countryDetailsForSchema?.fields?.address,
      addressItem: addressFormItem,
    });
  const defaultAddressItem = useMemo(() => {
    const deliveryAddress = readDeliveryAddress(
      fpi,
      getEffectiveDeliveryAddress(selectedAddress, restoredAddress)
    );
    // After a storefront country change the delivery location still belongs
    // to the previous country; a new address starts empty for the new one.
    if (
      !isDeliveryLocationInCountry(
        deliveryAddress,
        countryDetails,
        locationDetails
      )
    ) {
      return null;
    }
    return (
      getNewAddressFormSeed(
        deliveryAddress,
        schemaDefaultAddressItem,
        isCheckoutMap
      ) ?? schemaDefaultAddressItem
    );
  }, [
    fpi,
    selectedAddress,
    restoredAddress,
    schemaDefaultAddressItem,
    isCheckoutMap,
    countryDetails,
    locationDetails,
  ]);
  const pincodeInput = usePincodeInput();
  const addressFormItemRef = useRef(defaultAddressItem);

  useEffect(() => {
    if (!editingAddressId) {
      // Only update if it's actually different to prevent infinite loops
      // This is especially important when Google-selected addresses are used
      if (addressFormItemRef.current !== defaultAddressItem) {
        setAddressFormItem(defaultAddressItem);
        addressFormItemRef.current = defaultAddressItem;
      }
    }
  }, [editingAddressId]); // Removed defaultAddressItem from dependencies to break infinite loop



  const handleCountryChange = async (e, draft) => {
    const request = ++countryChangeRequest.current;
    // Set flag to prevent useEffect from resetting our selection
    isUserChangingCountry.current = true;

    const newSelectedCountry = findAddressCountry(countryCurrencies, e);

    if (!newSelectedCountry) {
      isUserChangingCountry.current = false;
      return false;
    }

    try {
      // Fetch country details and update store (this updates form schema)
      const response = await fetchCountrieDetails(
        {
          countryIsoCode: newSelectedCountry?.iso2,
        },
        { skipStoreUpdate: true },
      );
      if (request !== countryChangeRequest.current) return false;

      if (
        !response?.errors?.length &&
        response?.data?.country?.iso2 === newSelectedCountry.iso2
      ) {
        setSelectedCountry(newSelectedCountry);
        const countryInfo = response.data.country;
        setAddressFormItem(draft || null);
        fpi.custom.setValue("countryDetails", countryInfo);

        // Get the default currency from the selected country object
        // This ensures we use the correct currency structure
        const defaultCurrency =
          newSelectedCountry?.currencies?.find((c) => c.is_default) ||
          newSelectedCountry?.currencies?.[0] ||
          countryInfo.currency;

        // Update global i18n details to sync header country
        // This ensures the header shows the selected country
        setI18nDetails(
          {
            iso: countryInfo.iso2,
            phoneCode: countryInfo.phone_code,
            name: countryInfo.display_name,
          },
          defaultCurrency?.code || countryInfo.currency?.code,
        );

        // Reset flag after a delay to allow all state updates to complete
        // This prevents the useEffect from resetting the country back
        // Clear any existing timeout before setting a new one
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
        }
        timeoutRef.current = setTimeout(() => {
          isUserChangingCountry.current = false;
          timeoutRef.current = null;
        }, 1500);
        return true;
      } else {
        // Reset flag even if fetch fails
        isUserChangingCountry.current = false;
        if (timeoutRef.current) {
          clearTimeout(timeoutRef.current);
          timeoutRef.current = null;
        }
      }
    } catch (error) {
      if (request !== countryChangeRequest.current) return false;
      // Reset flag on error
      isUserChangingCountry.current = false;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
        timeoutRef.current = null;
      }
    }
    showSnackbar(t("resource.common.error_message"), "error");
    return false;
  };

  const handleCountrySearch = (event) => {
    setCountrySearchText(event);
  };

  const getFilteredCountries = () => {
    return getAddressCountryOptions(countryCurrencies, countrySearchText);
  };

  const getLocality = (posttype, postcode) => {
    return fpi
      .executeGQL(
        LOCALITY,
        {
          locality: posttype,
          localityValue: `${postcode}`,
          country:
            countryDetailsForSchema?.iso2 ||
            selectedCountry?.iso2 ||
            selectedCountry?.meta?.country_code,
        },
        { skipStoreUpdate: true },
      )
      .then((res) => {
        const data = { showError: false, errorMsg: "" };
        const localityObj = res?.data?.locality || false;
        if (localityObj) {
          localityObj?.localities.forEach((locality) => {
            switch (locality.type) {
              case "city":
                data.city = capitalize(locality.display_name);
                break;
              case "state":
                data.state = capitalize(locality.display_name);
                break;
              case "country":
                data.country = capitalize(locality.display_name);
                break;
              default:
                break;
            }
          });

          return data;
        } else {
          showSnackbar(
            res?.errors?.[0]?.message ||
              t("resource.common.address.pincode_verification_failure"),
          );
          data.showError = true;
          data.errorMsg =
            res?.errors?.[0]?.message ||
            t("resource.common.address.pincode_verification_failure");
          return data;
        }
      });
  };

  const resetAddressFlowState = () => {
    setIsNewAddress(true);
    setEditingAddressId(null);
    setAddressFormItem(defaultAddressItem);
    // Reset country details when closing edit mode
    setEditingAddressCountryDetails(null);
  };

  const getGuestPincode = useCallback(
    (pincodeOverride) => {
      const currentAddress = getEffectiveSelectedAddress();
      return String(
        pincodeOverride ||
          currentAddress?.area_code ||
          currentAddress?.pincode ||
          (pincodeDetails?.locality === "pincode" ? pincodeDetails.localityValue : "") ||
          locationDetails?.pincode ||
          ""
      ).trim();
    },
    [
      fpi,
      selectedAddress,
      restoredAddress,
      pincodeDetails?.localityValue,
    pincodeDetails?.locality,
      pincodeDetails?.locality,
      locationDetails?.pincode,
    ]
  );

  const deliveryLocationReady =
    hasRequiredAddressLocation(countryDetails, getEffectiveSelectedAddress()) ||
    hasRequiredAddressLocation(countryDetails, locationDetails);
  const deliveryLocationKey = JSON.stringify([
    countryDetails?.iso2,
    countryDetails?.fields?.serviceability_fields,
    locationDetails,
    selectedAddress,
  ]);

  function openGuestAddressFormLocal(pincodeOverride, prefillAddress) {
    const pincodeToUse = getGuestPincode(pincodeOverride);
    setIsAddressModalOpen(false);
    setIsPincodeModalOpen(false);
    setIsAddAddressModalOpen(true);

    // Guest already has a complete saved address (e.g. Change on cart): open the same
    // address form pre-filled and in edit mode so Save runs updateAddress.
    if (
      prefillAddress &&
      isGuestSelectedAddressReadyForCheckout(prefillAddress)
    ) {
      setIsNewAddress(false);
      setEditingAddressId(prefillAddress.id);
      setAddressFormItem({ ...prefillAddress });

      const pc = String(
        prefillAddress.area_code || prefillAddress.pincode || pincodeToUse || ""
      ).trim();
      if (
        pc &&
        (!String(prefillAddress.city || "").trim() ||
          !String(prefillAddress.state || "").trim())
      ) {
        getLocality("pincode", pc)
          .then((locality) => {
            if (!locality?.showError && (locality?.city || locality?.state)) {
              setAddressFormItem((prev) => {
                if (
                  !prev?.id ||
                  String(prev.id) !== String(prefillAddress.id)
                ) {
                  return prev;
                }
                return {
                  ...prev,
                  ...(locality.city && !prev?.city
                    ? { city: locality.city }
                    : {}),
                  ...(locality.state && !prev?.state
                    ? { state: locality.state }
                    : {}),
                  ...(locality.country && !prev?.country
                    ? { country: locality.country }
                    : {}),
                };
              });
            }
          })
          .catch(() => {});
      }
      return;
    }

    const effectiveAddress = getEffectiveSelectedAddress();
    // The storefront country can change after the delivery location was
    // chosen. That location's region fields and postcode belong to the old
    // country, so the form for the new country must not start from them.
    const currentLocationDetails = readLocationDetails(fpi, locationDetails);
    const isOtherCountry = (address) =>
      Boolean(address) &&
      !isDeliveryLocationInCountry(
        address,
        countryDetails,
        currentLocationDetails
      );
    const isEffectiveOtherCountry = isOtherCountry(effectiveAddress);
    const isPrefillOtherCountry = isOtherCountry(prefillAddress);
    const stalePincodes = new Set(
      [
        ...(isEffectiveOtherCountry
          ? [effectiveAddress.area_code, effectiveAddress.pincode]
          : []),
        ...(isPrefillOtherCountry
          ? [prefillAddress.area_code, prefillAddress.pincode]
          : []),
        ...(currentLocationDetails?.country_iso_code &&
        countryDetails?.iso2 &&
        String(currentLocationDetails.country_iso_code).toUpperCase() !==
          String(countryDetails.iso2).toUpperCase()
          ? [currentLocationDetails.pincode, currentLocationDetails.area_code]
          : []),
      ]
        .map((value) => String(value ?? "").trim())
        .filter(Boolean)
    );
    const seedPincode =
      (isEffectiveOtherCountry || isPrefillOtherCountry) &&
      stalePincodes.has(pincodeToUse)
        ? ""
        : pincodeToUse;
    // A guest completes their own delivery location here, so it is kept even
    // without a map (unlike Add New Address, which starts empty).
    let draft;
    if (prefillAddress) {
      draft = isPrefillOtherCountry
        ? getDeliveryDraftContact(prefillAddress) || {}
        : prefillAddress;
    } else if (isEffectiveOtherCountry) {
      draft = getDeliveryDraftContact(effectiveAddress) || {};
    } else {
      draft = needsDeliveryAddress(effectiveAddress)
        ? effectiveAddress
        : getNewAddressLocationDraft(effectiveAddress, defaultAddressItem) ||
          {};
    }
    const { id: draftId, ...draftFields } = draft;
    const initialDraft = {
      ...draftFields,
      ...(seedPincode ? { area_code: seedPincode, pincode: seedPincode } : {}),
    };

    setIsNewAddress(true);
    setEditingAddressId(null);
    setAddressFormItem(initialDraft);

    if (seedPincode) {
      getLocality("pincode", seedPincode)
        .then((locality) => {
          if (!locality?.showError && (locality?.city || locality?.state)) {
            setAddressFormItem((prev) => {
              if (prev?.area_code === seedPincode && !prev?.city) {
                return {
                  ...prev,
                  ...(locality.city ? { city: locality.city } : {}),
                  ...(locality.state ? { state: locality.state } : {}),
                  ...(locality.country ? { country: locality.country } : {}),
                };
              }
              return prev;
            });
          }
        })
        .catch(() => {
          // Form is already open with pincode — locality failure is non-fatal.
        });
    }
  }

  const openGuestAddressForm = (pincodeOverride, prefillAddress) => {
    if (!isDeliveryModalHost) {
      const pincodeToUse = getGuestPincode(pincodeOverride);
      pushCartDeliveryModalIntent(fpi, "OPEN_GUEST_ADDRESS_FORM", {
        pincode: pincodeToUse || undefined,
        prefillAddress: prefillAddress || undefined,
      });
      return;
    }
    openGuestAddressFormLocal(pincodeOverride, prefillAddress);
  };

  /**
   * Pincode / location entry for cart (guest + logged-in).
   * Always opens the global "Deliver to" {@link LocationModal} (Places + use current
   * location when header map is on; ServiceabilityInputs + Apply when maps are off).
   * Never opens the cart "Delivery Pincode" CHECK modal for this entry.
   */
  function openPincodeEntryModal({
    fromGuestCheckout: _fromGuestCheckout = false,
  } = {}) {
    if (!isDeliveryModalHost) {
      pushCartDeliveryModalIntent(fpi, "OPEN_PINCODE_MODAL", {
        fromGuestCheckout: Boolean(_fromGuestCheckout),
      });
      return;
    }

    setIsAddressModalOpen(false);
    setIsAddAddressModalOpen(false);
    setIsPincodeModalOpen(false);
    const shouldContinueGuestFlow =
      continueAddressFlowAfterLocation && !isLoggedIn;
    setIsGuestCheckoutInitiated(shouldContinueGuestFlow);
    pendingGuestAddressFormOpenRef.current = shouldContinueGuestFlow;
    pendingLoggedInAddressModalOpenRef.current =
      continueAddressFlowAfterLocation && isLoggedIn;
    if (continueAddressFlowAfterLocation) {
      previousGuestPincodeRef.current = getGuestPincode();
    }

    fetchAddresses().catch(() => {});
    fpi.custom.setValue("isServiceabilityModalOpen", true);
  }

  function requestOpenPincodeModalForGuest(fromGuestCheckout = false) {
    openPincodeEntryModal({ fromGuestCheckout });
  }

  function requestOpenAddressModal() {
    if (!isDeliveryModalHost) {
      pushCartDeliveryModalIntent(fpi, "OPEN_ADDRESS_MODAL");
      return;
    }
    setIsAddressModalOpen(true);
    setIsPincodeModalOpen(false);
    setIsAddAddressModalOpen(false);
  }

  function handleButtonClick() {
    const currentAddress = getEffectiveSelectedAddress();
    if (needsDeliveryAddress(currentAddress)) {
      openGuestAddressForm(getGuestPincode(), currentAddress);
      return;
    }
    if (isLoggedIn) {
      const pincodeToUse = getGuestPincode();
      if (!pincodeToUse && !deliveryLocationReady) {
        openPincodeEntryModal({ fromGuestCheckout: false });
        return;
      }
      if (!allAddress?.length) {
        if (!isDeliveryModalHost) {
          pushCartDeliveryModalIntent(fpi, "OPEN_ADD_ADDRESS_MODAL");
          return;
        }
        resetAddressFlowState();
        setIsAddressModalOpen(false);
        setIsAddAddressModalOpen(true);
        return;
      }
      requestOpenAddressModal();
      return;
    }

    const effectiveAddress = getEffectiveSelectedAddress();
    const hasFullAddress =
      isGuestSelectedAddressReadyForCheckout(effectiveAddress);
    const pincodeToUse = getGuestPincode();

    if (hasFullAddress) {
      openGuestAddressForm(pincodeToUse, effectiveAddress);
      return;
    }

    if (pincodeToUse || deliveryLocationReady) {
      openGuestAddressForm(pincodeToUse);
      return;
    }

    requestOpenPincodeModalForGuest();
  }
  function handleAddButtonClick() {
    resetAddressFlowState();
    setIsAddressModalOpen(false);
    setIsAddAddressModalOpen(true);
  }

  function closeModalLocal() {
    setIsAddressModalOpen(false);
    setIsPincodeModalOpen(false);
    setIsAddAddressModalOpen(false);
    setError(null);
    setIsGuestCheckoutInitiated(false);
    pendingGuestAddressFormOpenRef.current = false;
    pendingLoggedInAddressModalOpenRef.current = false;
    resetAddressFlowState();
  }

  function closeModal() {
    if (!isDeliveryModalHost) {
      pushCartDeliveryModalIntent(fpi, "CLOSE_ALL_MODALS");
      return;
    }
    closeModalLocal();
  }

  function handleBackFromAddAddress() {
    setIsAddAddressModalOpen(false);
    setIsAddressModalOpen(true);
  }
  async function gotoCheckout(id) {
    const quantityError = await validateCheckoutQuantity(fpi);
    if (quantityError) {
      showSnackbar(quantityError, "error");
      return false;
    }
    if (!cart_items?.id || !id) {
      showSnackbar(
        t("resource.cart.select_address_to_checkout") ||
          "Add a delivery address on the cart page to continue.",
        "error"
      );
      navigate("/cart/bag");
      // The existing fallback also navigates away, so the minicart may close.
      return true;
    }
    setIsGuestCheckoutInitiated(false);
    pendingGuestAddressFormOpenRef.current = false;
    const params = new URLSearchParams({
      id: cart_items.id,
      address_id: id,
    });
    if (buyNow) params.set("buy_now", "true");
    navigate(`/cart/checkout?${params.toString()}`, {
      state: {
        autoNaviagtedFromCart: true,
        addrId: id,
      },
    });
    return true;
  }

  function gotoCheckoutForAddressConfirmation() {
    if (!cart_items?.id) {
      navigate("/cart/bag");
      return;
    }
    const params = new URLSearchParams({
      id: cart_items.id,
      confirm_address: "true",
    });
    if (buyNow) params.set("buy_now", "true");
    setIsGuestCheckoutInitiated(false);
    pendingGuestAddressFormOpenRef.current = false;
    navigate(`/cart/checkout?${params.toString()}`);
  }

  useEffect(() => {
    if (!isDeliveryModalHost) return;
    const intent = customValues?.[CART_DELIVERY_MODAL_INTENT_KEY];
    if (!intent || typeof intent.id !== "number") return;
    if (intent.id === lastProcessedModalIntentIdRef.current) return;
    lastProcessedModalIntentIdRef.current = intent.id;
    fpi.custom.setValue(CART_DELIVERY_MODAL_INTENT_KEY, null);

    switch (intent.action) {
      case "OPEN_GUEST_ADDRESS_FORM":
        openGuestAddressFormLocal(intent.pincode, intent.prefillAddress);
        break;
      case "OPEN_PINCODE_MODAL":
        openPincodeEntryModal({
          fromGuestCheckout: Boolean(intent.fromGuestCheckout),
        });
        break;
      case "OPEN_ADDRESS_MODAL":
        setIsAddressModalOpen(true);
        setIsPincodeModalOpen(false);
        setIsAddAddressModalOpen(false);
        break;
      case "OPEN_ADD_ADDRESS_MODAL":
        resetAddressFlowState();
        setIsAddressModalOpen(false);
        setIsAddAddressModalOpen(true);
        break;
      case "CLOSE_ALL_MODALS":
        closeModalLocal();
        break;
      default:
        break;
    }
  }, [
    customValues?.[CART_DELIVERY_MODAL_INTENT_KEY],
    isDeliveryModalHost,
    fpi,
  ]);

  // Minicart-only guest flow: CHECK or Continue as guest → Deliver to → Apply
  // → full address form. The cart page keeps its existing flow.
  useEffect(() => {
    if (isLoggedIn) return;

    const isGlobalLocationModalOpen =
      !!customValues?.isServiceabilityModalOpen ||
      !!customValues?.isI18ModalOpen;

    if (isGlobalLocationModalOpen) {
      wasGlobalLocationModalOpen.current = true;
      return;
    }

    if (!isGuestCheckoutInitiated) {
      wasGlobalLocationModalOpen.current = false;
      return;
    }

    // Open full address form only after location modal closes post guest checkout click.
    if (!wasGlobalLocationModalOpen.current) {
      return;
    }

    if (!pendingGuestAddressFormOpenRef.current) {
      return;
    }

    const pincodeToUse = getGuestPincode();
    if (!pincodeToUse && !deliveryLocationReady) {
      setIsGuestCheckoutInitiated(false);
      pendingGuestAddressFormOpenRef.current = false;
      wasGlobalLocationModalOpen.current = false;
      return;
    }

    previousGuestPincodeRef.current = pincodeToUse;
    openGuestAddressForm(pincodeToUse);
    pendingGuestAddressFormOpenRef.current = false;
    wasGlobalLocationModalOpen.current = false;
  }, [
    isGuestCheckoutInitiated,
    isLoggedIn,
    customValues?.isServiceabilityModalOpen,
    customValues?.isI18ModalOpen,
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    selectedAddress?.geo_location,
    pincodeDetails?.localityValue,
    pincodeDetails?.locality,
    locationDetails?.pincode,
    deliveryLocationKey,
  ]);

  // Logged-in location flow: Deliver to → pincode/location Apply → saved
  // address selection, or the full address form when there are no saved addresses.
  useEffect(() => {
    if (!isLoggedIn || !pendingLoggedInAddressModalOpenRef.current) return;

    const isGlobalLocationModalOpen =
      !!customValues?.isServiceabilityModalOpen ||
      !!customValues?.isI18ModalOpen;

    if (isGlobalLocationModalOpen) {
      wasGlobalLocationModalOpen.current = true;
      return;
    }

    if (!wasGlobalLocationModalOpen.current || isAddressLoading) return;

    const pincodeToUse = getGuestPincode();
    if (!pincodeToUse && !deliveryLocationReady) {
      pendingLoggedInAddressModalOpenRef.current = false;
      wasGlobalLocationModalOpen.current = false;
      return;
    }

    pendingLoggedInAddressModalOpenRef.current = false;
    wasGlobalLocationModalOpen.current = false;

    if (allAddress?.length) {
      requestOpenAddressModal();
      return;
    }

    resetAddressFlowState();
    setIsAddressModalOpen(false);
    setIsAddAddressModalOpen(true);
  }, [
    isLoggedIn,
    isAddressLoading,
    allAddress?.length,
    customValues?.isServiceabilityModalOpen,
    customValues?.isI18ModalOpen,
    deliveryLocationKey,
  ]);

  useEffect(() => {
    if (!isGuestCheckoutInitiated || isLoggedIn) {
      return;
    }

    const isGlobalLocationModalOpen =
      !!customValues?.isServiceabilityModalOpen ||
      !!customValues?.isI18ModalOpen;
    if (isGlobalLocationModalOpen || isAddAddressModalOpen) {
      return;
    }

    const latestKnownPincode =
      selectedAddress?.area_code ||
      selectedAddress?.pincode ||
      (pincodeDetails?.locality === "pincode" ? pincodeDetails.localityValue : "") ||
      locationDetails?.pincode ||
      "";

    if (
      latestKnownPincode &&
      latestKnownPincode !== previousGuestPincodeRef.current
    ) {
      previousGuestPincodeRef.current = latestKnownPincode;
      openGuestAddressForm();
      pendingGuestAddressFormOpenRef.current = false;
    }
  }, [
    isGuestCheckoutInitiated,
    isLoggedIn,
    isAddAddressModalOpen,
    customValues?.isServiceabilityModalOpen,
    customValues?.isI18ModalOpen,
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    pincodeDetails?.localityValue,
    pincodeDetails?.locality,
    locationDetails?.pincode,
  ]);

  // Guest: serviceability "Apply" on cart (header modal) → open Add New Address on cart.
  useEffect(() => {
    if (isLoggedIn) return;
    if (!customValues?.guestOpenAddAddressAfterPincode) return;

    const onCartBag =
      routerLocation.pathname === "/cart/bag" ||
      routerLocation.pathname === "/cart/bag/";
    if (!onCartBag) {
      fpi.custom.setValue("guestOpenAddAddressAfterPincode", false);
      return;
    }

    fpi.custom.setValue("guestOpenAddAddressAfterPincode", false);

    const pc =
      selectedAddress?.area_code ||
      selectedAddress?.pincode ||
      locationDetails?.pincode ||
      "";
    if (!pc && !deliveryLocationReady) return;

    openGuestAddressForm(pc);
  }, [
    customValues?.guestOpenAddAddressAfterPincode,
    isLoggedIn,
    routerLocation.pathname,
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    locationDetails?.pincode,
    deliveryLocationKey,
  ]);

  const handlePincodeSubmit = async (data) => {
    const pincode = data?.pincode ?? data?.posttype;
    if (!pincode) {
      return;
    }
    const pincodeStr = pincode.toString();
    const deliveryPayload = {
      locality: "pincode",
      localityValue: pincodeStr,
    };
    try {
      const res = await fpi.executeGQL(LOCALITY, deliveryPayload);
      if (res.errors) {
        throw res?.errors?.[0];
      }
      const payload = {
        buyNow,
        includeAllItems: true,
        includeCodCharges: true,
        includeBreakup: true,
        areaCode: pincodeStr,
      };
      await fpi.executeGQL(CART_DETAILS, payload);
      await updatedSelectedAddress({
        area_code: pincodeStr,
        pincode: pincodeStr,
      });

      if (!isLoggedIn) {
        // Guest: pincode Apply success → Add New Address (then checkout on save; see addAddressCaller).
        openGuestAddressForm(pincodeStr);
      } else {
        setIsPincodeModalOpen(false);
        setError(null);
        setIsAddressModalOpen(true);
      }
    } catch (err) {
      setError({ message: err?.message || String(err) });
    }
  };

  function getFormattedAddress(addrs) {
    const addressParts = [
      addrs.address,
      addrs.area,
      addrs.landmark,
      addrs.sector,
      addrs.city,
      addrs.area_code ? `- ${addrs.area_code}` : "",
    ];

    return addressParts.filter(Boolean).join(", ");
  }

  function sameAddressId(a, b) {
    if (a == null || b == null) return false;
    return String(a) === String(b);
  }

  function getEffectiveSelectedAddress() {
    return readDeliveryAddress(
      fpi,
      getEffectiveDeliveryAddress(selectedAddress, restoredAddress)
    );
  }

  // Function to apply address without navigating to checkout
  const applyAddressToCart = useCallback(
    async (address, shouldNavigate = false, automatic = false) => {
      const customerBefore = getDeliveryCustomerIdentity(fpi);
      const selectionBefore = readDeliveryAddress(fpi, selectedAddress);
      if (automatic && needsDeliveryAddress(selectionBefore)) return false;
      const selectionKey = getDeliverySelectionKey(selectionBefore);
      const selectionChanged = () =>
        selectionKey !==
        getDeliverySelectionKey(readDeliveryAddress(fpi, selectedAddress));
      if (!cart_items?.id || !address?.id) {
        return false;
      }
      const cart_id = cart_items?.id;
      const addrId = address.id;
      const payload = {
        cartId: cart_id,
        buyNow,
        selectCartAddressRequestInput: {
          cart_id,
          id: addrId,
          billing_address_id: addrId,
        },
      };

      try {
        if (customerBefore !== "guest") {
          const addresses = await loadCustomerDeliveryAddresses(fpi);
          if (
            getDeliveryCustomerIdentity(fpi) !== customerBefore ||
            selectionChanged()
          )
            return false;
          if (!ownsDeliveryAddress(addresses, addrId)) {
            if (!automatic)
              showSnackbar(
                t("resource.common.address.choose_account_address"),
                "error"
              );
            return false;
          }
        }
        const res = await fpi.executeGQL(SELECT_ADDRESS, payload);
        // A newer map/saved-address selection wins over this older request.
        if (
          selectionChanged() ||
          getDeliveryCustomerIdentity(fpi) !== customerBefore
        )
          return false;
        const isValid = Boolean(res?.data?.selectAddress?.is_valid);
        const serviceabilityMessage =
          translateDynamicLabel(res?.data?.selectAddress?.message, t) ||
          t("resource.common.address.not_serviceable") ||
          "This address is not serviceable for your cart.";

        if (!isValid) {
          setSelectedAddressId(addrId);
          setAddrError({ id: addrId, message: serviceabilityMessage });
          showSnackbar(serviceabilityMessage, "error");
          return false;
        }

        setSelectedAddressId(addrId);
        setAddrError(null);

        const response = await updatedSelectedAddress(address, {
          canApply: () => getDeliveryCustomerIdentity(fpi) === customerBefore,
        });
        if (!response || getDeliveryCustomerIdentity(fpi) !== customerBefore)
          return false;
        await onAddressApplied(addrId);
        const latestAddress = readDeliveryAddress(fpi, address);
        if (
          !sameAddressId(latestAddress?.id, addrId) ||
          getDeliveryCustomerIdentity(fpi) !== customerBefore
        )
          return false;
        if (shouldNavigate) return await gotoCheckout(addrId);
        return true;
      } catch (error) {
        if (
          selectionChanged() ||
          getDeliveryCustomerIdentity(fpi) !== customerBefore
        )
          return false;
        if (error?.code === "ADDRESS_LOAD_FAILED") {
          showSnackbar(
            t("resource.common.address.address_load_failure"),
            "error"
          );
          return false;
        }
        setSelectedAddressId(addrId);
        setAddrError({
          id: addrId,
          message:
            error?.message ||
            t("resource.common.address.address_selection_failure"),
        });
        showSnackbar(
          error?.message ||
            t("resource.common.address.address_selection_failure"),
          "error"
        );
        return false;
      }
    },
    [
      selectedAddress,
      cart_items?.id,
      buyNow,
      fpi,
      updatedSelectedAddress,
      setSelectedAddressId,
      setAddrError,
      showSnackbar,
      t,
      gotoCheckout,
      onAddressApplied,
    ]
  );

  // Guest address IDs are not customer-owned merely because they survive in
  // the cart/store. Refresh the account list on each authenticated cart mount.
  useEffect(() => {
    if (!isLoggedIn || !userDetails?.user_id || !cart_items?.id)
      return undefined;
    const identity = getDeliveryCustomerIdentity(fpi);
    let active = true;
    loadCustomerDeliveryAddresses(fpi)
      .then((addresses) => {
        if (!active || getDeliveryCustomerIdentity(fpi) !== identity) return;
        const current = readDeliveryAddress(fpi);
        if (current?.id && !ownsDeliveryAddress(addresses, current.id)) {
          clearDeliveryAddressId(fpi, current);
          setSelectedAddressId("");
          setHasAutoAppliedAddress(false);
          hasPincodeMatchedRef.current = false;
          lastMatchedPincodeRef.current = "";
          lastGuestCartAreaSyncKey.current = "";
        }
      })
      .catch(() => {
        // Checkout retries this check and displays a relevant loading error.
      });
    return () => {
      active = false;
    };
  }, [
    fpi,
    isLoggedIn,
    userDetails?.user_id,
    cart_items?.id,
    selectedAddress?.id,
  ]);

  async function handleGuestCheckoutClick() {
    try {
      // Ignored after a header country switch: it belongs to the old country.
      const cartAddressId = getCartAddressIdForCountry(fpi, cart_items);
      const currentAddress = getEffectiveSelectedAddress();
      if (currentAddress && !currentAddress.id) {
        gotoCheckoutForAddressConfirmation();
        return true;
      }
      // Minicart-only guard: checkout itself cannot collect or edit a missing
      // mobile number, so return the guest to the prefilled address form first.
      if (continueAddressFlowAfterLocation && !isLoggedIn) {
        const effectiveMiniCartAddress = getEffectiveSelectedAddress();
        const checkoutAddressId =
          cartAddressId || selectedAddressId || effectiveMiniCartAddress?.id;
        const miniCartAddress =
          effectiveMiniCartAddress ||
          allAddress?.find((address) =>
            sameAddressId(address?.id, checkoutAddressId)
          ) ||
          (isGuestSelectedAddressReadyForCheckout(addressFormItem)
            ? addressFormItem
            : null);

        if (
          isGuestSelectedAddressReadyForCheckout(miniCartAddress) &&
          !hasAddressMobileNumber(miniCartAddress)
        ) {
          const pincodeToUse = String(
            miniCartAddress.area_code || miniCartAddress.pincode || ""
          ).trim();
          setIsGuestCheckoutInitiated(false);
          pendingGuestAddressFormOpenRef.current = false;
          openGuestAddressForm(pincodeToUse, miniCartAddress);
          return false;
        }
      }

      if (cart_items?.id && cartAddressId) {
        if (
          currentAddress?.id &&
          !sameAddressId(currentAddress.id, cartAddressId)
        ) {
          return applyAddressToCart(currentAddress, true);
        }
        return gotoCheckout(cartAddressId);
      }

      const effectiveAddress = getEffectiveSelectedAddress();

      if (isGuestSelectedAddressReadyForCheckout(effectiveAddress)) {
        const addrId = effectiveAddress.id;
        if (sameAddressId(cartAddressId, addrId)) {
          return gotoCheckout(cartAddressId);
        }
        return gotoCheckout(addrId);
      }

      const pincodeToUse = getGuestPincode();
      if (pincodeToUse || deliveryLocationReady) {
        gotoCheckoutForAddressConfirmation();
        return true;
      }

      requestOpenPincodeModalForGuest(true);
      return false;
    } catch (_error) {
      const fallbackPincode = getGuestPincode();
      if (fallbackPincode || deliveryLocationReady) {
        gotoCheckoutForAddressConfirmation();
        return true;
      }
      requestOpenPincodeModalForGuest(true);
      return false;
    }
  }

  /**
   * Resolves the checkout destination for the cart CTA.
   *
   * Mirrors the contract of `handleGuestCheckoutClick`: resolves `true` only
   * when the user was navigated away, and `false` when the flow stays on the
   * page to collect a pincode or address. Callers hosted inside a dismissable
   * surface (the minicart) must not close that surface on `false`, otherwise
   * the modal host unmounts along with the form the user still has to fill.
   */
  async function handleCartCheckoutClick() {
    if (!cart_items?.id) {
      navigate("/cart/bag");
      return true;
    }

    let currentAddress = getEffectiveSelectedAddress();
    let customerAddresses = allAddress;
    if (currentAddress && !currentAddress.id) {
      gotoCheckoutForAddressConfirmation();
      return true;
    }
    // After a header country switch the cart's stored address and any saved
    // address abroad belong to the previous country.
    const cartAddressId = getCartAddressIdForCountry(fpi, cart_items);
    const switchedCountryIso = getHeaderCountrySwitch(fpi);

    if (isLoggedIn) {
      const identity = getDeliveryCustomerIdentity(fpi);
      const selectionKey = getDeliverySelectionKey(currentAddress);
      let addresses;
      try {
        addresses = await loadCustomerDeliveryAddresses(fpi);
        customerAddresses = addresses;
      } catch {
        if (getDeliveryCustomerIdentity(fpi) === identity)
          showSnackbar(
            t("resource.common.address.address_load_failure"),
            "error"
          );
        return false;
      }
      if (getDeliveryCustomerIdentity(fpi) !== identity) return false;
      currentAddress = getEffectiveSelectedAddress();
      if (
        currentAddress?.id &&
        selectionKey !== getDeliverySelectionKey(currentAddress)
      )
        return false;
      const foreignSelection =
        currentAddress?.id &&
        !ownsDeliveryAddress(addresses, currentAddress.id);
      const foreignCartAddress =
        cartAddressId && !ownsDeliveryAddress(addresses, cartAddressId);
      if (
        foreignSelection ||
        (foreignCartAddress && !currentAddress?.id) ||
        (currentAddress && !currentAddress.id)
      ) {
        if (foreignSelection) clearDeliveryAddressId(fpi, currentAddress);
        gotoCheckoutForAddressConfirmation();
        return true;
      }
    }

    if (cartAddressId) {
      if (
        currentAddress?.id &&
        !sameAddressId(currentAddress.id, cartAddressId)
      ) {
        return applyAddressToCart(currentAddress, true);
      }
      return gotoCheckout(cartAddressId);
    }

    if (!isLoggedIn) {
      return handleGuestCheckoutClick();
    }

    const eligibleAddresses = switchedCountryIso
      ? customerAddresses.filter(
          (address) => getAddressCountryIso(address) === switchedCountryIso
        )
      : customerAddresses;
    const resolvedId =
      currentAddress?.id ||
      (ownsDeliveryAddress(eligibleAddresses, selectedAddressId)
        ? selectedAddressId
        : "") ||
      eligibleAddresses.find((address) => address?.is_default_address)?.id ||
      eligibleAddresses[0]?.id ||
      "";

    if (!resolvedId) {
      const pincodeToUse = getGuestPincode();
      if (!pincodeToUse && !deliveryLocationReady) {
        openPincodeEntryModal({ fromGuestCheckout: false });
        return false;
      }
      gotoCheckoutForAddressConfirmation();
      return true;
    }

    const addrObj = customerAddresses.find((address) =>
      sameAddressId(address.id, resolvedId)
    );

    if (!addrObj) {
      if (!customerAddresses.length) {
        if (!isDeliveryModalHost) {
          pushCartDeliveryModalIntent(fpi, "OPEN_ADD_ADDRESS_MODAL");
          return false;
        }
        resetAddressFlowState();
        setIsAddressModalOpen(false);
        setIsAddAddressModalOpen(true);
        return false;
      }
      requestOpenAddressModal();
      return false;
    }

    return applyAddressToCart(addrObj, true);
  }

  // Reset auto-apply flag when user logs out
  useEffect(() => {
    if (!isLoggedIn) {
      setHasAutoAppliedAddress(false);
    }
  }, [isLoggedIn]);

  /**
   * Auto-apply default/most recent address for logged-in users when no pincode is entered
   *
   * This effect automatically selects and applies a user's address when:
   * 1. User is logged in
   * 2. Addresses have finished loading
   * 3. Cart is ready
   * 4. No pincode or address is currently set
   *
   * Priority: Pincode from header > Default address > Most recently added address
   *
   * IMPORTANT: This effect should NOT run if there's a pincode in locationDetails,
   * even if it hasn't been matched to an address yet. The pincode matching effect
   * will handle that case.
   *
   * The effect includes cleanup to prevent state updates after component unmount
   * and handles errors gracefully without disrupting user experience.
   */
  useEffect(() => {
    // Only run for logged-in users
    if (!isLoggedIn) {
      return;
    }

    // Wait for addresses to finish loading
    if (isAddressLoading) {
      return;
    }

    // Only run if addresses are loaded
    if (!allAddress?.length) {
      return;
    }

    // Only run if cart is ready
    if (!cart_items?.id) {
      return;
    }

    // CRITICAL: Do NOT auto-apply address if there's a pincode in locationDetails
    // This preserves the pincode entered in the header, even if it doesn't match any saved address
    // The pincode matching effect (below) will handle matching pincode to addresses
    if (locationDetails?.pincode) {
      // If there's a pincode, reset auto-apply flag and let pincode matching effect handle it
      if (hasAutoAppliedAddress) {
        setHasAutoAppliedAddress(false);
      }
      return;
    }

    // Synchronously read localStorage as a guard against the React hydration
    // race: on page refresh, selectedAddress (fpi store subscription) and
    // restoredAddress (useLocalStorage state) can both be null during the
    // initial effect flush even though localStorage already has the user's
    // address. Without this check the effect would incorrectly auto-apply the
    // default address before the store/state have settled.
    let lsAddressGuard = null;
    try {
      if (typeof localStorage !== "undefined") {
        const raw = localStorage.getItem("selectedAddress");
        if (raw && raw !== "null") lsAddressGuard = JSON.parse(raw);
      }
    } catch {
      lsAddressGuard = null;
    }

    const restoredAddressExists =
      restoredAddress?.id &&
      allAddress.some((addr) => sameAddressId(addr?.id, restoredAddress.id));
    const hasCurrentSelectedAddress =
      Boolean(selectedAddress) ||
      Boolean(restoredAddressExists) ||
      Boolean(restoredAddress && !restoredAddress.id) ||
      Boolean(lsAddressGuard);

    // Only run if no address is currently selected.
    // On refresh, selectedAddress may not be hydrated yet, so keep a valid
    // restored address instead of replacing it with the default address.
    if (hasCurrentSelectedAddress) {
      // Reset flag if address is set (user might have selected it)
      if (hasAutoAppliedAddress) {
        setHasAutoAppliedAddress(false);
      }
      return;
    }

    // Only run if no address has been auto-applied yet
    if (hasAutoAppliedAddress) {
      return;
    }

    // Find the address to use: default first, then most recently added (last in array)
    let addressToApply = null;
    // After a header country switch only that country's default address is
    // auto-applied; otherwise the cart stays without an address.
    const switchedCountryIso = getHeaderCountrySwitch(fpi);

    if (switchedCountryIso) {
      addressToApply =
        allAddress.find(
          (addr) =>
            addr?.is_default_address &&
            getAddressCountryIso(addr) === switchedCountryIso
        ) || null;
    } else if (defaultAddress?.id) {
      // Use default address if available
      addressToApply = defaultAddress;
    } else if (allAddress?.length > 0) {
      // Fallback to most recently added address (last in array)
      // Since addresses are typically returned in order, the last one is most recent
      addressToApply = allAddress[allAddress.length - 1];
    }

    // Apply the address if found - do this immediately to avoid flash
    if (addressToApply?.id) {
      // Set flag before applying to prevent duplicate calls
      setHasAutoAppliedAddress(true);

      // Use a flag to track if component is still mounted to prevent state updates after unmount
      let isMounted = true;

      // Apply address immediately and reset flag if it fails (e.g., cart not ready)
      applyAddressToCart(addressToApply, false, true)
        .then((success) => {
          // Only update state if component is still mounted
          if (!isMounted) return;

          if (!success) {
            // Reset flag if application failed so it can retry
            setHasAutoAppliedAddress(false);
          }
        })
        .catch(() => {
          // Handle any unexpected errors gracefully
          if (isMounted) {
            setHasAutoAppliedAddress(false);
            // Error is non-critical, user can manually select address if needed
          }
        });

      // Cleanup function to prevent state updates after unmount
      return () => {
        isMounted = false;
      };
    }
  }, [
    isLoggedIn,
    isAddressLoading,
    allAddress,
    defaultAddress,
    locationDetails?.pincode,
    selectedAddress,
    restoredAddress,
    hasAutoAppliedAddress,
    applyAddressToCart,
    cart_items?.id,
  ]);

  /**
   * Match pincode with user addresses when pincode is entered in PDP
   *
   * This effect handles the case when a pincode is entered:
   * 1. If pincode matches any address, select that address (prioritize default)
   * 2. If pincode doesn't match any address, show only pincode (no address)
   *
   * Only runs for logged-in users. Non-logged-in users continue to work as before.
   */
  useEffect(() => {
    // Only run for logged-in users
    if (!isLoggedIn) {
      hasPincodeMatchedRef.current = false;
      lastMatchedPincodeRef.current = "";
      return;
    }

    // Wait for addresses to finish loading
    if (isAddressLoading) {
      return;
    }

    // Only run if cart is ready
    if (!cart_items?.id) {
      return;
    }

    if (needsDeliveryAddress(getEffectiveSelectedAddress())) return;

    // Only run if pincode is entered (from PDP or elsewhere)
    // Also check selectedAddress?.area_code for pincode preserved via localStorage after login
    const currentPincode =
      locationDetails?.pincode ||
      selectedAddress?.area_code ||
      selectedAddress?.pincode;
    if (!currentPincode) {
      // Reset flags when pincode is cleared
      hasPincodeMatchedRef.current = false;
      lastMatchedPincodeRef.current = "";
      return;
    }

    // Skip if we've already processed this exact pincode
    if (
      hasPincodeMatchedRef.current &&
      lastMatchedPincodeRef.current === currentPincode
    ) {
      return;
    }

    // If no addresses available, just show pincode (no address to match)
    if (!allAddress?.length) {
      // Mark as processed to prevent re-running
      hasPincodeMatchedRef.current = true;
      lastMatchedPincodeRef.current = currentPincode;

      // Clear any selected address if pincode doesn't match
      if (selectedAddressId) {
        setSelectedAddressId("");
      }

      return;
    }

    // Find addresses that match the pincode (in the header-switched country only)
    const switchedCountryIso = getHeaderCountrySwitch(fpi);
    const matchingAddresses = allAddress.filter(
      (addr) =>
        addr?.area_code?.toString() === currentPincode?.toString() &&
        (!switchedCountryIso ||
          getAddressCountryIso(addr) === switchedCountryIso)
    );

    // Check if currently selected address (from global store) matches the pincode
    const globalSelectedAddress = selectedAddress?.id
      ? allAddress.find((addr) => addr?.id === selectedAddress.id)
      : null;
    const globalAddressMatchesPincode =
      globalSelectedAddress?.area_code?.toString() ===
      currentPincode?.toString();

    // Check if currently selected address (from local state) matches the pincode
    const currentSelectedAddress = allAddress.find(
      (addr) => addr?.id === selectedAddressId
    );
    const currentAddressMatchesPincode =
      currentSelectedAddress?.area_code?.toString() ===
      currentPincode?.toString();

    // If no matching addresses found, clear selected address and show only pincode
    if (matchingAddresses.length === 0) {
      // Mark as processed to prevent re-running
      hasPincodeMatchedRef.current = true;
      lastMatchedPincodeRef.current = currentPincode;

      // Clear selected address if it exists and doesn't match the pincode
      if (selectedAddressId && !currentAddressMatchesPincode) {
        // Clear selected address to show only pincode
        setSelectedAddressId("");
        if (!hasSelectedAddressDetails(selectedAddress)) {
          clearSelectedAddress?.();
        }
      }

      // Refetch cart with the pincode to ensure items are shown with correct serviceability
      // This is important after login when pincode doesn't match any saved address
      // Run this regardless of whether there's a selectedAddressId or not
      if (cart_items?.id && currentPincode) {
        const payload = {
          buyNow,
          includeAllItems: true,
          includeCodCharges: true,
          includeBreakup: true,
          areaCode: currentPincode.toString(),
        };
        fpi.executeGQL(CART_DETAILS, payload);
      }
      return;
    }

    // If matching addresses found, prioritize:
    // 1. Currently selected address from global store (if it matches pincode)
    // 2. Default address (if it matches pincode)
    // 3. First matching address
    let addressToApply = null;

    // First, check if the address from global store matches the pincode
    if (globalAddressMatchesPincode && globalSelectedAddress?.id) {
      addressToApply = globalSelectedAddress;
    } else {
      // If global selected address doesn't match, check for default address
      const defaultMatchingAddress = matchingAddresses.find(
        (addr) => addr?.is_default_address
      );

      if (defaultMatchingAddress?.id) {
        // Use default address if it matches the pincode
        addressToApply = defaultMatchingAddress;
      } else {
        // Use first matching address if no default matches
        const [firstMatchingAddress] = matchingAddresses;
        addressToApply = firstMatchingAddress;
      }
    }

    // Apply the matching address if it's different from currently selected
    // and the currently selected address doesn't already match the pincode
    // IMPORTANT: Don't override if user has already selected an address that matches the pincode
    if (
      addressToApply?.id &&
      selectedAddressId !== addressToApply.id &&
      !currentAddressMatchesPincode &&
      !globalAddressMatchesPincode
    ) {
      // Mark that we're processing this pincode
      hasPincodeMatchedRef.current = true;
      lastMatchedPincodeRef.current = currentPincode;

      // Use a flag to track if component is still mounted
      let isMounted = true;

      applyAddressToCart(addressToApply, false, true)
        .then((success) => {
          if (!isMounted) return;

          if (success) {
            setSelectedAddressId(addressToApply.id);
          } else {
            // Reset flag if application failed so it can retry
            hasPincodeMatchedRef.current = false;
          }
        })
        .catch(() => {
          // Handle errors gracefully
          if (isMounted) {
            // Reset flag on error so it can retry
            hasPincodeMatchedRef.current = false;
            // Error is non-critical, user can manually select address if needed
          }
        });

      // Cleanup function to prevent state updates after unmount
      return () => {
        isMounted = false;
      };
    } else if (currentAddressMatchesPincode || globalAddressMatchesPincode) {
      // If current address (local or global) already matches, mark as processed
      // This prevents re-applying when user comes back from checkout
      hasPincodeMatchedRef.current = true;
      lastMatchedPincodeRef.current = currentPincode;

      // Sync local state with global store if they differ but both match pincode
      if (
        globalAddressMatchesPincode &&
        selectedAddressId !== selectedAddress?.id
      ) {
        setSelectedAddressId(selectedAddress.id);
      }
    }
  }, [
    isLoggedIn,
    isAddressLoading,
    allAddress,
    locationDetails?.pincode,
    selectedAddress?.geo_location,
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    applyAddressToCart,
    cart_items?.id,
    clearSelectedAddress,
    fpi,
    selectedAddressId,
  ]);

  const selectAddress = (id = "") => {
    const findAddress = allAddress.find(
      (item) => item?.id === selectedAddressId
    );
    if (!cart_items?.id) {
      showSnackbar(
        t("resource.common.address.address_selection_failure"),
        "error"
      );
      return;
    }
    const addrId = id.length ? id : findAddress?.id;
    const addressToApply =
      allAddress.find((item) => item?.id === addrId) || findAddress;

    // Safety check: ensure address exists before proceeding
    if (!addressToApply?.id) {
      showSnackbar(
        t("resource.common.address.address_selection_failure"),
        "error"
      );
      return;
    }

    // Mark that user is selecting address to prevent sync effect from interfering
    isUserSelectingAddressRef.current = true;

    // Same as checkout: apply delivery address to cart only; user taps Checkout separately.
    applyAddressToCart(addressToApply, false)
      .then((success) => {
        if (success) {
          closeModal();
        }
      })
      .catch(() => {
        // Handle any unexpected errors - don't close modal on error
        // Error is already handled in applyAddressToCart
      })
      .finally(() => {
        // Reset flag after a short delay to allow state updates to complete
        setTimeout(() => {
          isUserSelectingAddressRef.current = false;
        }, 100);
      });
  };

  const addAddressCaller = async (formData) => {
    const payload = sanitizeAddressPayload(formData);

    // choose the right mutation
    const runMutation = isEditing
      ? updateAddressMutation?.(payload, editingAddressId)
      : addAddressMutation?.(payload);

    if (!runMutation) return;

    try {
      const res = await runMutation;

      // EDIT FLOW
      if (isEditing) {
        const success = res?.data?.updateAddress?.success;
        if (!success) {
          const fieldErrors =
            res?.errors?.[0]?.extensions?.details?.field_errors;
          if (!fieldErrors || Object.keys(fieldErrors).length === 0) {
            showSnackbar(
              res?.errors?.[0]?.message ??
                t("resource.common.address.address_update_failure"),
              "error"
            );
          }
          return { success: false, errors: res?.errors };
        }

        const updatedId = res?.data?.updateAddress?.id || editingAddressId;

        showSnackbar(
          t("resource.common.address.address_update_success"),
          "success"
        );

        await fetchAddresses();
        setSelectedAddressId(updatedId);
        setIsAddAddressModalOpen(false);
        setAddrError(null);
        resetAddressFlowState();

        if (isLoggedIn) {
          setIsAddressModalOpen(true);
        } else {
          setIsAddressModalOpen(false);
          await applyAddressToCart({ ...payload, id: updatedId }, false);
        }
        return { success: true };
      }

      // ADD FLOW
      const success = res?.data?.addAddress?.success;
      if (!success) {
        const fieldErrors = res?.errors?.[0]?.extensions?.details?.field_errors;
        if (!fieldErrors || Object.keys(fieldErrors).length === 0) {
          showSnackbar(
            res?.errors?.[0]?.message ??
              t("resource.common.address.address_addition_failure"),
            "error"
          );
        }
        return { success: false, errors: res?.errors };
      }

      const newId = res?.data?.addAddress?.id;

      // Construct the newly saved address from formData and response data
      // This ensures we have the complete address object with all required fields
      const newlySavedAddress = {
        ...formData,
        id: newId,
        is_default_address: Boolean(res?.data?.addAddress?.is_default_address),
      };

      await fetchAddresses();
      setSelectedAddressId(newId);
      setAddrError(null);
      setIsAddAddressModalOpen(false);
      setIsGuestCheckoutInitiated(false);
      pendingGuestAddressFormOpenRef.current = false;

      if (isLoggedIn) {
        setIsAddressModalOpen(true);
      }

      // Apply address to cart but stay on cart page — user clicks "Continue as guest" to go to checkout.
      await applyAddressToCart(newlySavedAddress, false);
      return { success: true };
    } catch (e) {
      // network/unknown error for both add & update
      showSnackbar(
        t("resource.common.address.address_addition_failure"),
        "error"
      );
      return { success: false, errors: [{ message: e?.message }] };
    }
  };

  // simplified: just set state when an id exists
  const handleEditAddress = async (address = {}) => {
    if (!address?.id) return;

    // Reset country details at the start to clear any stale state from previous edits
    setEditingAddressCountryDetails(null);

    // Fetch country details for the address being edited BEFORE opening the modal
    // This ensures the form schema uses the correct country's field structure from the start
    // Extract country ISO code from address - handle both object and string formats
    const addressCountryIso = getAddressCountryIso(address);

    // Always fetch country details if we have a country ISO, even if it matches header country
    // This ensures we have the latest country details and clears any stale state
    // IMPORTANT: We await the fetch to ensure country details are set before opening the modal
    if (addressCountryIso) {
      if (addressCountryIso !== countryDetails?.iso2) {
        // Address country is different from header country - fetch its details
        try {
          const response = await fetchCountrieDetails(
            {
              countryIsoCode: addressCountryIso,
            },
            { skipStoreUpdate: true }
          ); // Don't update global store, only use for form schema

          if (!response?.errors?.length && response?.data?.country?.iso2 === addressCountryIso) {
            setEditingAddressCountryDetails(response.data.country);
          } else {
            // Keep the form closed when its country schema cannot be loaded.
            showSnackbar(t("resource.common.error_message"), "error");
            return;
          }
        } catch (error) {
          // Keep the form closed when its country schema cannot be loaded.
          showSnackbar(t("resource.common.error_message"), "error");
          return;
        }
      } else {
        // Address country matches header country - explicitly set to null to use header country details
        setEditingAddressCountryDetails(null);
      }
    } else {
      // No country ISO found - use header country details
      setEditingAddressCountryDetails(null);
    }

    // Set address item and open modal AFTER country details are fetched/set
    // This ensures formSchema is correct when the form renders
    setIsNewAddress(false);
    setEditingAddressId(address.id);
    setAddressFormItem({
      ...address,
      country_phone_code: address.country_phone_code || address.country_code ||
        findAddressCountry(countryCurrencies, getAddressCountryIso(address))?.phone_code,
    });
    setIsAddressModalOpen(true);
    setIsAddAddressModalOpen(true);
  };

  const getFallbackAddressId = (removedId) => {
    const availableAddresses = (allAddress || []).filter(
      (item) => item?.id && item.id !== removedId
    );
    if (!availableAddresses.length) {
      return "";
    }
    const fallbackDefault = availableAddresses.find(
      (item) => item?.is_default_address
    );
    return fallbackDefault?.id || availableAddresses?.[0]?.id || "";
  };

  const handleRemoveAddress = (addressId) => {
    if (!addressId) {
      return;
    }

    // Check if the address being deleted is a default address
    const addressToDelete = allAddress?.find((addr) => addr?.id === addressId);
    if (addressToDelete?.is_default_address) {
      showSnackbar(
        t("resource.common.address.default_address_cannot_be_deleted") ||
          "Default address cannot be deleted. Please contact support team",
        "error"
      );
      return;
    }

    removeAddressMutation?.(addressId)?.then((res) => {
      if (res?.data?.removeAddress?.is_deleted) {
        const fallbackId = getFallbackAddressId(addressId);
        setSelectedAddressId(fallbackId);
        setAddrError(null);
        showSnackbar(
          t("resource.common.address.address_deletion_success"),
          "success"
        );
        fetchAddresses();
        if (!fallbackId) {
          clearSelectedAddress?.();
          setIsAddressModalOpen(false);
        }
      } else {
        showSnackbar(
          t("resource.common.address.address_deletion_failure"),
          "error"
        );
      }
    });
  };

  const addressTags = useMemo(() => {
    // Use restored address from localStorage if selectedAddress from store is null
    // This ensures tags are displayed correctly on page refresh before global store is populated
    const addressToUse = selectedAddress || restoredAddress;
    if (!addressToUse) return [];

    const tags = [];

    // Add "Default" tag if this is the default address
    if (addressToUse?.is_default_address) {
      tags.push("Default");
    }

    // Add address type tag (Home, Office, etc.) if available
    if (addressToUse?.address_type) {
      // Capitalize first letter
      const formattedType =
        addressToUse.address_type.charAt(0).toUpperCase() +
        addressToUse.address_type.slice(1);
      tags.push(formattedType);
    }

    return tags;
  }, [selectedAddress, restoredAddress]);

  const deliveryLocation = useMemo(() => {
    // Use restored address from localStorage if selectedAddress from store is null
    const addressToUse = selectedAddress || restoredAddress;
    if (addressToUse) {
      return getAddressStr(addressToUse);
    }
    return deliveryLocationInfo.join(", ");
  }, [
    isServiceability,
    selectedAddress,
    restoredAddress,
    deliveryLocationInfo,
  ]);

  const resolvedPincodeForDisplay = useMemo(() => {
    const fromSel =
      selectedAddress?.area_code || selectedAddress?.pincode || "";
    const fromRestore =
      restoredAddress?.area_code || restoredAddress?.pincode || "";
    const displayValue = String(
      fromSel ||
        fromRestore ||
        (pincodeDetails?.locality === "pincode" ? pincodeDetails.localityValue : "") ||
        locationDetails?.pincode ||
        ""
    ).trim();
    return displayValue;
  }, [
    selectedAddress?.area_code,
    selectedAddress?.pincode,
    restoredAddress?.area_code,
    restoredAddress?.pincode,
    pincodeDetails?.localityValue,
    pincodeDetails?.locality,
    locationDetails?.pincode,
  ]);

  const btnLabel =
    !isServiceabilityPincodeOnly || (isServiceability && isHeaderMap)
      ? t("resource.cart.select_location")
      : t("resource.cart.enter_pin_code");

  /** Guest CTA: true when cart has address_id or selected/restored address is full enough to pay (matches checkout click logic). */
  const guestHasCheckoutAddress = useMemo(() => {
    const effectiveAddress = getEffectiveSelectedAddress();
    if (needsDeliveryAddress(effectiveAddress)) return false;
    if (getCartAddressIdForCountry(fpi, cart_items)) return true;
    return isGuestSelectedAddressReadyForCheckout(effectiveAddress);
  }, [cart_items?.address_id, selectedAddress, restoredAddress, countryDetails]);

  return {
    pincode: resolvedPincodeForDisplay,
    deliveryLocation,
    addressTags,
    btnLabel,
    pincodeInput,
    error,
    isPincodeModalOpen,
    isAddressModalOpen,
    onAddButtonClick: handleAddButtonClick,
    onChangeButtonClick: handleButtonClick,
    onGuestCheckoutClick: handleGuestCheckoutClick,
    onCheckoutClick: handleCartCheckoutClick,
    guestHasCheckoutAddress,
    onPincodeSubmit: handlePincodeSubmit,
    onCloseModalClick: closeModal,
    onBackFromAddAddress: handleBackFromAddAddress,
    defaultAddress: defaultAddress ? [defaultAddress] : [],
    otherAddresses,
    selectedAddressId,
    setSelectedAddressId,
    addAddress: addAddressCaller,
    showGoogleMap: isCheckoutMap,
    mapApiKey,
    getLocality,
    isAddAddressModalOpen,
    isGuestUser: !isLoggedIn,
    isNewAddress,
    selectAddress,
    addrError,
    isInternationalShippingEnabled: isInternational,
    addressFormSchema: formSchema,
    addressItem: addressFormItem || defaultAddressItem,
    onCountryChange: handleCountryChange,
    handleCountrySearch,
    getFilteredCountries,
    selectedCountry,
    countryDetails: countryDetailsForSchema, // Use address country details when editing
    // Return country ISO for form key to force re-render when country changes
    formKey: countryDetailsForSchema?.iso2 || countryDetails?.iso2 || "default",
    updateAddress: handleEditAddress,
    removeAddress: handleRemoveAddress,
    user: userDataForForm,
  };
};

export default useCartDeliveryLocation;
