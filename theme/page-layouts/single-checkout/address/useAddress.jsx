import { useEffect, useState, useRef, useMemo, useCallback } from "react";
import {
  useGlobalStore,
  useNavigate,
  useGlobalTranslation,
} from "fdk-core/utils";
import { useLocation, useSearchParams } from "react-router-dom";
import {
  CHECKOUT_LANDING,
  FETCH_SHIPMENTS,
  SELECT_ADDRESS,
} from "../../../queries/checkoutQuery";
import { LOCALITY } from "../../../queries/logisticsQuery";
import { CART_DETAILS } from "../../../queries/cartQuery";
import { ADDRESS_LIST } from "../../../queries/addressQuery";
import { isDeliveryAddressLocationCurrent } from "../../../components/header/location-modal/delivery-location";
import {
  getCheckoutAddressState,
  isCheckoutAddressConfirmed,
} from "../../../helper/checkout-address-state";
import {
  capitalize,
  translateDynamicLabel,
  isValidErrorMessage,
} from "../../../helper/utils";
import useInternational from "../../../components/header/useInternational";
import useHyperlocal from "../../../components/header/location-modal/useHyperlocal";
import {
  readDeliveryAddress,
  getDeliverySelectionKey,
  getDeliveryCustomerIdentity,
  getNewAddressFormSeed,
  getDeliveryDraftContact,
  readLocationDetails,
  ownsDeliveryAddress,
  withPincodeLocality,
} from "../../../helper/delivery-address-selection";
import { loadCustomerDeliveryAddresses } from "../../../helper/hooks/useDeliveryAddressOwnership";
import {
  getAddressCountryIso,
  getAddressCountryOptions,
  findAddressCountry,
  isDeliveryLocationInCountry,
} from "../../../helper/address-country";
import {
  getAddressInput,
  getAddressFieldErrors,
} from "../../../helper/address-input";
import {
  useAddressFormSchema,
  useGoogleMapConfig,
  useSnackbar,
  useThemeFeature,
} from "../../../helper/hooks";

const useAddress = (
  setShowShipment,
  setShowPayment,
  fpi,
  {
    requireConfirmation = false,
    ready = true,
    onCartUpdated,
    initialShipmentRequest,
  } = {}
) => {
  const { t } = useGlobalTranslation("translation");
  const allAddresses =
    useGlobalStore(fpi.getters.ADDRESS)?.address || undefined;
  const isAddressLoading =
    useGlobalStore(fpi.getters.ADDRESS)?.loading || false;

  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const cart_id = searchParams.get("id");
  const address_id = requireConfirmation
    ? null
    : searchParams.get("address_id");
  const buyNow = JSON.parse(searchParams?.get("buy_now") || "false");
  const [selectedAddressId, setSelectedAddressId] = useState(address_id || "");
  const [invalidAddressError, setInvalidAddressError] = useState(null);
  const [openModal, setOpenModal] = useState(false);
  const [isNewAddress, setIssNewAddress] = useState(true);
  const [addressItem, setAddressItem] = useState(false);
  const countryChangeRequest = useRef(0);

  const [modalTitle, setModalTitle] = useState("");
  const [addressLoader, setAddressLoader] = useState(false);
  const [hideAddress, setHideAddress] = useState(false);
  const [isShipmentLoading, setIsShipmentLoading] = useState(!!address_id);
  const [isCartValid, setIsCartValid] = useState(true);
  const initializedAddressKey = useRef(null);
  const addressUpdatePending = useRef(false);
  const pendingAddressId = useRef(null);
  const checkoutScope = useRef(null);
  const selectionRevision = useRef(0);
  useEffect(() => {
    const scope = { active: true, pathname: location.pathname };
    checkoutScope.current = scope;
    return () => {
      scope.active = false;
      initializedAddressKey.current = null;
      addressUpdatePending.current = false;
    };
  }, [fpi, location.pathname, cart_id, buyNow]);
  const guardCheckoutRequest = () => {
    const scope = checkoutScope.current;
    const identity = getDeliveryCustomerIdentity(fpi);
    return () =>
      !!scope?.active &&
      checkoutScope.current === scope &&
      getDeliveryCustomerIdentity(fpi) === identity &&
      (typeof window === "undefined" ||
        !window.location?.pathname ||
        window.location.pathname === scope.pathname);
  };
  const getInitializationKey = (id) =>
    JSON.stringify([getDeliveryCustomerIdentity(fpi), cart_id, buyNow, id]);

  const getDefaultAddress =
    allAddresses?.filter((item) => item?.is_default_address) || [];
  const getOtherAddress =
    allAddresses?.filter((item) => !item?.is_default_address) || [];
  const { selectedAddress } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE);
  const CART = useGlobalStore(fpi.getters.CART);
  const { cart_items } = CART || {};
  const { showSnackbar } = useSnackbar();
  const { isServiceability } = useThemeFeature({ fpi });
  const { isCheckoutMap } = useGoogleMapConfig({ fpi });

  const {
    isInternational,
    countryCurrencies,
    countryDetails,
    currentCountry,
    fetchCountrieDetails,
    setI18nDetails,
  } = useInternational({
    fpi,
  });
  const { updatedSelectedAddress, clearSelectedAddress } = useHyperlocal(fpi);
  const [selectedCountry, setSelectedCountry] = useState(currentCountry);
  const [countrySearchText, setCountrySearchText] = useState("");
  // Track country details for the address being edited
  const [editingAddressCountryDetails, setEditingAddressCountryDetails] = useState(null);

  useEffect(() => {
    // Don't open modal if:
    // 1. Address has been successfully added (address_id exists in URL)
    // 2. We're on order-status or order-tracking page
    // 3. Addresses are still loading
    if (isSavingAddress.current || isUserClosingModal.current) return;
    if (requireConfirmation && allAddresses?.length) return;
    const isOrderStatusPage =
      location.pathname.includes("/order-status") ||
      location.pathname.includes("/order-tracking");

    if (address_id || isOrderStatusPage) {
      return;
    }

    // Don't open modal if addresses are still loading
    if (isAddressLoading) {
      return;
    }

    // Only open the modal when allAddresses has been fetched and is explicitly empty.
    // allAddresses === undefined means the store is not yet initialized (still loading),
    // so we must NOT open the modal in that case to avoid showing it to logged-in users
    // who already have addresses (the fetch just hasn't completed yet).
    const shouldOpenForGuest =
      Array.isArray(allAddresses) && !allAddresses.length;
    const shouldOpenForOtherMode =
      cart_items?.checkout_mode === "other" && !hideAddress;

    if (shouldOpenForGuest || shouldOpenForOtherMode) {
      showAddNewAddressModal();
    }
  }, [allAddresses, address_id, isAddressLoading]);

  useEffect(() => {
    // CRITICAL CHECKS FIRST - Don't open modal if:
    // 1. Address_id exists in URL (user navigated with an address selected)
    // 2. selectedAddressId is set in state (address is already selected)
    // 3. We're on order-status or order-tracking page
    // 4. Address exists in allAddresses matching address_id or selectedAddressId
    // These checks must happen FIRST before any other logic
    if (isSavingAddress.current || isUserClosingModal.current) return;
    if (requireConfirmation && allAddresses?.length) return;
    const isOrderStatusPage =
      location.pathname.includes("/order-status") ||
      location.pathname.includes("/order-tracking");

    // IMPORTANT: Don't close modal if user is actively editing or adding an address
    // OR if we're currently saving an address (prevent race condition)
    // OR if user explicitly closed the modal (prevent auto-reopening)
    // Check if we're in edit mode (addressItem is set and isNewAddress is false)
    // OR if user explicitly clicked "Add New Address" button (isUserClickingAddNewAddress ref)
    // OR if we're adding a new address (isNewAddress is true and modal is open)
    const isEditingAddress = addressItem && !isNewAddress;
    const isAddingNewAddress = isNewAddress && openModal;
    const isUserExplicitlyAdding = isUserClickingAddNewAddress.current;
    const isUserInteractingWithModal = isEditingAddress || isAddingNewAddress || isUserExplicitlyAdding || isSavingAddress.current || isUserClosingModal.current;

    // PRIMARY CHECK: If address_id exists in URL, NEVER open modal
    // Also close modal if it's already open (shouldn't happen, but safety check)
    // This handles the case when user navigates to checkout with an address
    // BUT don't close if:
    // - User is actively editing an existing address (addressItem set and isNewAddress false)
    // - User explicitly clicked "Add New Address" button (isUserClickingAddNewAddress ref is true)
    // - We're saving an address
    if (address_id) {
      // If we're saving an address, the modal should already be closed
      // But if it's still open for some reason, close it forcefully
      if (isSavingAddress.current && openModal) {
        setOpenModal(false);
        setIssNewAddress(false); // Break the isAddingNewAddress calculation
        return;
      }
      // Check if user is actively interacting with modal (editing or explicitly adding)
      const isEditingExistingAddress = addressItem && !isNewAddress;
      const isUserExplicitlyAdding = isUserClickingAddNewAddress.current; // User clicked "Add New Address" button
      // A country change re-seeds addressItem and re-runs this effect long
      // after the Add New Address click; the customer is still filling it in.
      const isChangingNewAddressCountry =
        isNewAddress && isCountryChangedInNewAddressModal.current;
      const isUserInteracting =
        isEditingExistingAddress ||
        isUserExplicitlyAdding ||
        isChangingNewAddressCountry;

      if (openModal && !isUserInteracting) {
        setOpenModal(false);
        setIssNewAddress(false); // Reset to prevent isAddingNewAddress from being true
      }
      return;
    }

    // SECONDARY CHECK: If selectedAddressId is set, don't open modal
    // Also close modal if it's already open
    // This prevents opening when address is selected but URL hasn't updated yet
    // BUT don't close if:
    // - User is actively editing an existing address (addressItem set and isNewAddress false)
    // - User explicitly clicked "Add New Address" button (isUserClickingAddNewAddress ref is true)
    if (selectedAddressId) {
      // Check if user is actively interacting with modal (editing or explicitly adding)
      const isEditingExistingAddress = addressItem && !isNewAddress;
      const isUserExplicitlyAdding = isUserClickingAddNewAddress.current; // User clicked "Add New Address" button
      const isChangingNewAddressCountry =
        isNewAddress && isCountryChangedInNewAddressModal.current;
      const isUserInteracting =
        isEditingExistingAddress ||
        isUserExplicitlyAdding ||
        isChangingNewAddressCountry;
      
      if (openModal && !isUserInteracting) {
        setOpenModal(false);
        setIssNewAddress(false); // Reset to prevent isAddingNewAddress from being true
      }
      return;
    }

    // Don't open modal on order-status pages
    if (isOrderStatusPage) {
      return;
    }

    // Don't open modal if addresses are still loading
    if (isAddressLoading) {
      return;
    }

    // TERTIARY CHECK: Verify if address_id or selectedAddressId exists in allAddresses
    // This is an additional safety check to prevent opening modal when address is selected
    const targetAddressId = address_id || selectedAddressId;
    if (targetAddressId && allAddresses && allAddresses.length > 0) {
      const addressExists = allAddresses.some(
        (addr) => addr?.id === targetAddressId
      );
      if (addressExists) {
        if (openModal && !isUserInteractingWithModal) {
          setOpenModal(false);
        }
        return;
      }
    }

    // Don't open modal if we have addresses and one is already selected
    // This handles the case where user logged in with existing addresses
    // and a pincode-only selectedAddress from guest session
    const hasAddresses = allAddresses && allAddresses.length > 0;
    // Check if address is selected via URL param, state, or selectedAddress object
    const hasSelectedAddress = selectedAddressId || address_id || selectedAddress?.id;

    // If we have addresses and an address is selected (even if selectedAddress is pincode-only),
    // don't open the modal - the address selection is already handled
    // BUT don't close if user is actively editing or adding a new address
    if (hasAddresses && hasSelectedAddress) {
      if (openModal && !isUserInteractingWithModal) {
        setOpenModal(false);
      }
      return;
    }

    // Only open modal if:
    // 1. Serviceability is enabled
    // 2. selectedAddress is pincode-only (no id)
    // 3. No address_id in URL and no selectedAddressId in state (CRITICAL: Don't open if address is already selected)
    // 4. selectedAddress.id doesn't match address_id or selectedAddressId
    // 5. User didn't explicitly click "Add New Address" (this is automatic opening, not user-initiated)
    const hasAddressSelected = address_id || selectedAddressId || selectedAddress?.id;
    const selectedAddressHasId = selectedAddress?.id;
    const addressMatchesSelected = 
      (address_id && selectedAddressHasId === address_id) ||
      (selectedAddressId && selectedAddressHasId === selectedAddressId);
    
    // CRITICAL: Don't open modal if:
    // - address_id exists in URL (address already selected)
    // - selectedAddressId exists in state (address already selected)
    // - selectedAddress.id exists (address already selected)
    // - selectedAddress.id matches address_id or selectedAddressId (address already selected)
    // - User explicitly clicked "Add New Address" (this check is for automatic opening only)
    // - User explicitly closed the modal (prevent auto-reopening)
    if (
      isServiceability && 
      selectedAddress && 
      !selectedAddress.id && 
      !hasAddressSelected && 
      !addressMatchesSelected &&
      !isUserClickingAddNewAddress.current &&
      !isUserClosingModal.current
    ) {
      showAddNewAddressModal();
    }
  }, [
    selectedAddress,
    isServiceability,
    address_id,
    isAddressLoading,
    allAddresses,
    selectedAddressId,
    openModal,
    setOpenModal,
    addressItem,
    isNewAddress,
  ]);

  // Track if we're in the middle of a user-initiated country change
  const isUserChangingCountry = useRef(false);
  const timeoutRef = useRef(null);
  // Track if we're currently saving an address to prevent useEffect from interfering
  const isSavingAddress = useRef(false);
  const addressSaveRequest = useRef(null);
  // Track if user explicitly clicked "Add New Address" button (user-initiated action)
  const isUserClickingAddNewAddress = useRef(false);
  // Track if user explicitly closed the modal (clicked X button) to prevent auto-reopening
  const isUserClosingModal = useRef(false);
  // The customer chose another country inside the open Add New Address form.
  // That form is theirs to finish; it is cleared whenever the modal closes.
  const isCountryChangedInNewAddressModal = useRef(false);

  useEffect(() => {
    // Only sync selectedCountry with currentCountry if:
    // 1. Modal is closed (user not actively editing) - always sync when modal closes
    // 2. OR modal just opened (initial sync) - only if selectedCountry is not set
    // 3. AND user is not actively changing the country
    if (currentCountry && !openModal && !isUserChangingCountry.current) {
      // Modal is closed - sync with header country
      setSelectedCountry(currentCountry);
    } else if (
      currentCountry &&
      openModal &&
      !isUserChangingCountry.current &&
      !selectedCountry
    ) {
      // Modal just opened and no country selected yet - initial sync
      setSelectedCountry(currentCountry);
    }
    // IMPORTANT: When modal is open AND selectedCountry is already set,
    // DO NOT sync even if currentCountry changes. This prevents the reset loop
    // when user changes country in address modal dropdown.
  }, [currentCountry, openModal, selectedCountry]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      countryChangeRequest.current += 1;
      if (timeoutRef.current) {
        clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  // Fetch country details for the selected address when it's loaded
  // This ensures the form schema is ready when user edits the address for the first time
  useEffect(() => {
    // Only run if we have a selected address ID and addresses are loaded
    // Don't run if modal is open (user is actively editing)
    if (!selectedAddressId || !allAddresses?.length || openModal) {
      return;
    }

    // Find the selected address
    const selectedAddress = allAddresses.find(
      (addr) => addr?.id === selectedAddressId
    );

    if (!selectedAddress) {
      return;
    }

    // Extract country ISO code from the selected address
    const addressCountryIso = getAddressCountryIso(selectedAddress);

    // If address country is different from header country, fetch its details
    // This pre-loads the country details so editing works correctly on first attempt
    let isMounted = true;
    
    if (
      addressCountryIso &&
      addressCountryIso !== countryDetails?.iso2 &&
      addressCountryIso !== editingAddressCountryDetails?.iso2
    ) {
      fetchCountrieDetails(
        {
          countryIsoCode: addressCountryIso,
        },
        { skipStoreUpdate: true }
      )
        .then((response) => {
          // Only update state if component is still mounted and modal is still closed
          if (isMounted && !openModal && !response?.errors?.length && response?.data?.country?.iso2 === addressCountryIso) {
            setEditingAddressCountryDetails(response.data.country);
          }
        })
        .catch(() => {
          // Silently fail - will fetch again when editing
        });
    } else if (
      addressCountryIso &&
      addressCountryIso === countryDetails?.iso2
    ) {
      // Address country matches header country - ensure we're using header country details
      setEditingAddressCountryDetails(null);
    }
    
    // Cleanup function to prevent state updates after unmount or when modal opens
    return () => {
      isMounted = false;
    };
  }, [
    selectedAddressId,
    allAddresses,
    countryDetails?.iso2,
    editingAddressCountryDetails?.iso2,
    openModal,
    fetchCountrieDetails,
  ]);

  // Determine which country details to use: address country when editing, header country otherwise
  const countryDetailsForSchema = useMemo(() => {
    return editingAddressCountryDetails || countryDetails;
  }, [editingAddressCountryDetails, countryDetails]);

  // A saved address can only be delivered to in the current shipping country;
  // selectAddress rejects any other. Unknown countries stay deliverable, and
  // with international shipping off the API alone decides, as before.
  const shippingCountryIso = countryDetails?.iso2;
  const isAddressDeliverable = useCallback(
    (address) =>
      !isInternational ||
      isDeliveryLocationInCountry(address, { iso2: shippingCountryIso }, null),
    [isInternational, shippingCountryIso]
  );

  // Explain the disabled Deliver button as soon as such an address is selected,
  // with the same message selectAddress shows. Only this warning is cleared
  // here; errors returned by selectAddress are left for it to manage.
  useEffect(() => {
    const address = allAddresses?.find(
      (item) => String(item?.id) === String(selectedAddressId)
    );
    if (address && !isAddressDeliverable(address)) {
      const message = t(
        "resource.dynamic_label.the_selected_address_does_not_match_with_the_shipping_country"
      );
      setInvalidAddressError((current) =>
        current?.id === address.id && current?.message === message
          ? current
          : { id: address.id, message, isCountryMismatch: true }
      );
      return;
    }
    setInvalidAddressError((current) =>
      current?.isCountryMismatch ? null : current
    );
  }, [allAddresses, selectedAddressId, isAddressDeliverable, t]);

  // Add New Address is seeded from the header location, which is pincode-only;
  // restore the city/state its pincode lookup already resolved.
  // Depend on values, not object identity: a new seed object resets the open
  // form, so a store refresh with the same location must not discard input.
  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS);
  const schemaCountryIso = countryDetailsForSchema?.iso2;
  const schemaAddressFields = countryDetailsForSchema?.fields?.address;
  const schemaFieldSlugs = Array.isArray(schemaAddressFields)
    ? schemaAddressFields.map((field) => field?.slug).join("|")
    : null;
  const {
    pincode: locationPincode,
    area_code: locationAreaCode,
    city: locationCity,
    state: locationState,
    country_iso_code: locationCountryIso,
  } = locationDetails || {};
  const seededAddressItem = useMemo(
    () =>
      withPincodeLocality(
        addressItem,
        {
          pincode: locationPincode,
          area_code: locationAreaCode,
          city: locationCity,
          state: locationState,
          country_iso_code: locationCountryIso,
        },
        schemaCountryIso,
        schemaFieldSlugs === null
          ? null
          : schemaFieldSlugs.split("|").map((slug) => ({ slug }))
      ),
    [
      addressItem,
      locationPincode,
      locationAreaCode,
      locationCity,
      locationState,
      locationCountryIso,
      schemaCountryIso,
      schemaFieldSlugs,
    ]
  );

  const { formSchema, defaultAddressItem } = useAddressFormSchema({
    fpi,
    countryCode: countryDetailsForSchema?.phone_code,
    countryIso: countryDetailsForSchema?.iso2,
    addressTemplate: countryDetailsForSchema?.fields?.address_template?.checkout_form,
    addressFields: countryDetailsForSchema?.fields?.address,
    addressItem: seededAddressItem || null,
  });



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
        // Set before setAddressItem: that update re-runs the modal effect.
        if (openModal && isNewAddress)
          isCountryChangedInNewAddressModal.current = true;
        setAddressItem(draft || false);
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

  const getFilteredCountries = () =>
    getAddressCountryOptions(countryCurrencies, countrySearchText);

  useEffect(() => {
    if (address_id) {
      setSelectedAddressId(address_id);
    }
  }, [address_id]);

  useEffect(() => {
    // Only set default address if there's no address_id in URL and no selectedAddressId
    // This prevents overriding user's manual selection
    if (address_id) {
      return;
    }
    if (getDefaultAddress.length && !selectedAddressId) {
      setSelectedAddressId(getDefaultAddress?.[0].id);
    } else if (getOtherAddress.length && !selectedAddressId) {
      setSelectedAddressId(getOtherAddress?.[0]?.id);
    }
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, [allAddresses, address_id]);

  useEffect(() => {
    if (requireConfirmation || !ready) return;
    if (!address_id || !cart_id) {
      initializedAddressKey.current = null;
      return;
    }
    if (!Array.isArray(allAddresses)) return;
    const key = getInitializationKey(address_id);
    if (initializedAddressKey.current === key) return;
    initializedAddressKey.current = key;
    const isCurrent = guardCheckoutRequest();
    const paymentReturn = !!(
      searchParams.get("payment_mode") ||
      searchParams.get("aggregator_name") ||
      searchParams.get("failed") ||
      searchParams.get("error")
    );
    const alreadySelected = isCheckoutAddressConfirmed(fpi, location.state, {
      cartId: cart_id,
      addressId: address_id,
      buyNow,
    });
    if (!alreadySelected && !paymentReturn) {
      selectAddress(address_id);
      return;
    }
    // Cart/address confirmation already selected the backend address. Only
    // load its shipments; do not repeat SelectAddress or location updates.
    if (!paymentReturn) setShowShipment(true);
    onFailedGetCartShipmentDetails(address_id)
      .then(() => {
        if (initializedAddressKey.current !== key || !isCurrent()) return;
        if (alreadySelected)
          navigate(`${location.pathname}${location.search}`, {
            replace: true,
            state: null,
          });
      })
      .catch(() => {
        if (isCurrent())
          showSnackbar(t("resource.common.error_message"), "error");
      });
  }, [
    address_id,
    cart_id,
    buyNow,
    requireConfirmation,
    ready,
    Array.isArray(allAddresses),
    location.state,
    location.search,
    navigate,
  ]);

  const resetAddressState = () => {
    isCountryChangedInNewAddressModal.current = false;
    setOpenModal(false);
    setIssNewAddress(true);
    setAddressItem(false);
    setModalTitle("");
    // Reset the flag when modal closes
    isUserChangingCountry.current = false;
    // Clear any pending timeout
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }
    // Reset country details when closing edit mode
    setEditingAddressCountryDetails(null);
  };

  // Handle modal close - track user-initiated close to prevent auto-reopening
  const handleModalClose = () => {
    isUserClosingModal.current = true;
    isCountryChangedInNewAddressModal.current = false;
    setOpenModal(false);
    setIssNewAddress(true);
    setAddressItem(false);
    setModalTitle("");
    // Clear editing country details so it doesn't persist to next modal open
    setEditingAddressCountryDetails(null);
    // Reset the flag after a delay to allow useEffect to process it
    setTimeout(() => {
      isUserClosingModal.current = false;
    }, 500);
  };

  const editAddress = async (item) => {
    setModalTitle(t("resource.common.address.edit_address"));
    
    // DO NOT call setI18nDetails here - it would change the header country
    // The header country should remain as the user's preference
    // We only use the address's country for the form schema, not for the header

    // Extract country ISO code from address - handle both object and string formats
    const addressCountryIso = getAddressCountryIso(item);

    // Check if we already have the correct country details loaded
    // Only reset and fetch if we're editing a different country or don't have country details yet
    const needsCountryFetch =
      addressCountryIso &&
      addressCountryIso !== countryDetails?.iso2 &&
      addressCountryIso !== editingAddressCountryDetails?.iso2;

    if (needsCountryFetch) {
      // Address country is different from header country and we don't have it loaded - fetch its details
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
    } else if (
      addressCountryIso &&
      addressCountryIso === countryDetails?.iso2
    ) {
      // Address country matches header country - explicitly set to null to use header country details
      setEditingAddressCountryDetails(null);
    } else if (!addressCountryIso) {
      // No country ISO found - use header country details
      setEditingAddressCountryDetails(null);
    }
    // If addressCountryIso matches editingAddressCountryDetails?.iso2, keep the existing value

    // Set address item and open modal
    // If country details were already pre-loaded, formSchema will be correct immediately
    // If we just fetched them, they'll update and formSchema will regenerate
    setAddressItem({
      ...item,
      phone: {
        mobile: item?.phone?.mobile || item?.phone,
        countryCode: String(item?.phone?.countryCode || item?.country_phone_code || item?.country_code || findAddressCountry(countryCurrencies, addressCountryIso)?.phone_code || "").replace(/\+/g, ""),
        isValidNumber: true,
      },
    });
    setIssNewAddress(false);
    setOpenModal(true);
  };

  const continueAfterAddressSave = async (id, isCurrent) => {
    try {
      let addresses;
      if (getDeliveryCustomerIdentity(fpi) !== "guest") {
        // Refresh ownership once. selectAddress can reuse this verified result.
        await loadCustomerDeliveryAddresses(fpi);
      } else {
        const response = await fpi.executeGQL(
          ADDRESS_LIST,
          {},
          { skipStoreUpdate: true }
        );
        if (!isCurrent()) return;
        if (
          response?.errors?.length ||
          !Array.isArray(response?.data?.addresses?.address)
        )
          throw new Error(t("resource.common.address.address_load_failure"));
        addresses = response.data.addresses.address;
        fpi.store?.dispatch?.({
          type: "address/setAddresses",
          payload: response.data.addresses,
        });
      }
      if (!isCurrent()) return;
      await selectAddress(id, addresses);
    } catch (error) {
      if (isCurrent())
        showSnackbar(
          error?.message || t("resource.common.address.address_load_failure"),
          "error"
        );
    } finally {
      if (isCurrent()) {
        isSavingAddress.current = false;
        setAddressLoader(false);
      }
    }
  };

  const completeAddressSave = (id, isCurrent) => {
    setSelectedAddressId(String(id));
    resetAddressState();
    isUserClickingAddNewAddress.current = false;
    // Close on mutation success. Selection and repricing continue behind the
    // closed form, with auto-opening paused until that work has settled.
    continueAfterAddressSave(id, isCurrent);
  };

  const addAddress = (obj) => {
    const isCurrent = guardCheckoutRequest();
    if (!isCurrent()) return;
    if (addressSaveRequest.current) return addressSaveRequest.current;
    if (
      obj?.geo_location?.latitude === "" &&
      obj?.geo_location?.longitude === ""
    ) {
      delete obj.geo_location;
    }
    for (const key in obj) {
      if (obj[key] === undefined) {
        delete obj[key]; // Removes undefined values directly from the original object
      }
    }
    // Convert country object to country name string if it's an object
    // Handles: countryCurrencies objects (with name/display_name/iso2) and API country objects
    if (obj.country && typeof obj.country === "object" && obj.country !== null) {
      obj.country = obj.country.display_name || obj.country.name || obj.country.iso2 || String(obj.country);
    }
    // Remove any existing country_phone_code to prevent accumulation of plus signs
    delete obj.country_phone_code;
    // Clean countryCode by removing all plus signs, then add a single plus
    const cleanCountryCode = String(obj.phone?.countryCode || countryDetailsForSchema?.phone_code || "").replace(/\+/g, "");
    obj.country_phone_code = cleanCountryCode ? `+${cleanCountryCode}` : "";
    if (obj.phone && typeof obj.phone === "object") obj.phone = obj.phone.mobile;
    obj.country_iso_code = countryDetailsForSchema?.iso2 || obj.country_iso_code;
    isSavingAddress.current = true;
    setAddressLoader(true);
    const payload = {
      address2Input: getAddressInput(obj, { isNew: true }),
    };
    const request = fpi
      .executeGQL(
        `mutation AddAddress($address2Input: Address2Input) {
          addAddress(address2Input: $address2Input) {
          id
          is_default_address
          success
        }
    }`,
        payload
      )
      .then((res) => {
        if (!isCurrent()) return;
        if (res?.data?.addAddress?.success && res.data.addAddress.id) {
          if (cart_items?.checkout_mode === "other") {
            setHideAddress(true);
          }
          showSnackbar(
            t("resource.common.address.address_addition_success"),
            "success"
          );
          completeAddressSave(res.data.addAddress.id, isCurrent);
          return { success: true };
        } else {
          isSavingAddress.current = false;
          const fieldErrors = getAddressFieldErrors(res?.errors);
          if (Object.keys(fieldErrors).length === 0) {
            showSnackbar(
              res?.errors?.[0]?.message ??
                t("resource.common.address.new_address_creation_failure"),
              "error"
            );
          }
          setAddressLoader(false);
          return { success: false, errors: res?.errors };
        }
      })
      .catch((err) => {
        if (!isCurrent()) return;
        isSavingAddress.current = false;
        setAddressLoader(false);
        showSnackbar(
          err?.message ?? t("resource.common.address.new_address_creation_failure"),
          "error"
        );
        return { success: false, errors: [{ message: err?.message }] };
      })
      .finally(() => {
        if (addressSaveRequest.current === request)
          addressSaveRequest.current = null;
      });
    addressSaveRequest.current = request;
    return request;
  };

  const updateAddress = (obj) => {
    const isCurrent = guardCheckoutRequest();
    if (!isCurrent()) return;
    if (addressSaveRequest.current) return addressSaveRequest.current;
    if (
      obj?.geo_location?.latitude === "" &&
      obj?.geo_location?.longitude === ""
    ) {
      delete obj.geo_location;
    }
    for (const key in obj) {
      if (obj[key] === undefined) {
        delete obj[key]; // Removes undefined values directly from the original object
      }
    }
    // Convert country object to country name string if it's an object
    // Handles: countryCurrencies objects (with name/display_name/iso2) and API country objects
    if (obj.country && typeof obj.country === "object" && obj.country !== null) {
      obj.country = obj.country.display_name || obj.country.name || obj.country.iso2 || String(obj.country);
    }
    // Remove any existing country_phone_code to prevent accumulation of plus signs
    delete obj.country_phone_code;
    // Clean countryCode by removing all plus signs, then add a single plus
    const cleanCountryCode = obj?.phone?.countryCode?.replace(/\+/g, "") || "";
    obj.country_phone_code = cleanCountryCode ? `+${cleanCountryCode}` : "";
    obj.phone = obj?.phone?.mobile;
    // Also clean country_code if it exists to prevent issues
    if (obj.country_code) {
      obj.country_code = obj.country_code.replace(/\+/g, "");
      if (obj.country_code) {
        obj.country_code = `+${obj.country_code}`;
      }
    }

    const add = obj;
    delete add?.custom_json;
    delete add?.otherAddressType;
    /* eslint-disable no-underscore-dangle */
    delete add?.__typename;

    const payload = {
      id: selectedAddressId,
      address2Input: getAddressInput(add),
    };

    isSavingAddress.current = true;
    setAddressLoader(true);
    const request = fpi
      .executeGQL(
        `mutation UpdateAddress($address2Input: Address2Input, $id: String) {
        updateAddress(address2Input: $address2Input, id: $id) {
        id
        is_default_address
        success
        is_updated
        }
    }`,
        payload
      )
      .then((res) => {
        if (!isCurrent()) return;
        if (res?.data?.updateAddress?.success && res.data.updateAddress.id) {
          showSnackbar(
            t("resource.common.address.address_update_success"),
            "success"
          );
          completeAddressSave(res.data.updateAddress.id, isCurrent);
          return { success: true };
        } else {
          isSavingAddress.current = false;
          setAddressLoader(false);
          const fieldErrors = getAddressFieldErrors(res?.errors);
          if (Object.keys(fieldErrors).length === 0) {
            showSnackbar(
              res?.errors?.[0]?.message ||
                t("resource.common.address.address_update_failure"),
              "error"
            );
          }
          return { success: false, errors: res?.errors };
        }
      })
      .catch((err) => {
        if (!isCurrent()) return;
        isSavingAddress.current = false;
        setAddressLoader(false);
        showSnackbar(
          err?.message ?? t("resource.common.address.address_update_failure"),
          "error"
        );
        return { success: false, errors: [{ message: err?.message }] };
      })
      .finally(() => {
        if (addressSaveRequest.current === request)
          addressSaveRequest.current = null;
      });
    addressSaveRequest.current = request;
    return request;
  };

  const removeAddress = () => {
    const isCurrent = guardCheckoutRequest();
    if (!isCurrent()) return;
    const deletedAddressId = selectedAddressId;

    // Check if the address being deleted is a default address
    const addressToDelete = allAddresses?.find(
      (addr) => addr?.id === deletedAddressId
    );
    if (addressToDelete?.is_default_address) {
      showSnackbar(
        t("resource.common.address.default_address_cannot_be_deleted") ||
          "Default address cannot be deleted. Please contact support team",
        "error"
      );
      return;
    }

    fpi
      .executeGQL(
        `
    mutation RemoveAddress($id: String) {
        removeAddress(id: $id){
            id
            is_deleted
        }
    }`,
        { id: deletedAddressId }
      )
      .then((res) => {
        if (!isCurrent()) return;
        const { is_deleted } = res?.data?.removeAddress ?? {};

        if (is_deleted) {
          // Clear selected address from global store if the deleted address was selected
          if (selectedAddress?.id === deletedAddressId) {
            clearSelectedAddress?.();
          }
          
          // Fetch updated addresses and select the next appropriate address
          fpi
            .executeGQL(CHECKOUT_LANDING, { includeBreakup: true, buyNow, id: cart_id })
            .then((data) => {
              if (!isCurrent()) return;
              const updatedAddresses = data?.data?.addresses?.address || [];
              
              // Find default address first, if no default then find first address
              const defaultAddress = updatedAddresses.find(
                (addr) => addr?.is_default_address
              );
              const addressToSelect = defaultAddress || updatedAddresses[0];
              
              if (addressToSelect?.id && typeof addressToSelect.id === "string") {
                // Select the next appropriate address without navigating to order summary
                const addressIdString = addressToSelect.id;
                const payload = {
                  cartId: cart_id,
                  buyNow,
                  selectCartAddressRequestInput: {
                    cart_id,
                    id: addressIdString,
                    billing_address_id: addressIdString,
                  },
                };
                
                fpi
                  .executeGQL(SELECT_ADDRESS, payload)
                  .then((res) => {
                    if (!isCurrent()) return;
                    if (res?.data?.selectAddress?.is_valid) {
                      // Update selectedAddressId state
                      setSelectedAddressId(addressIdString);
                      // Update query parameter without navigation
                      try {
                        const newParams = new URLSearchParams(searchParams);
                        newParams.set("address_id", addressIdString);
                        setSearchParams(newParams, { replace: true });
                      } catch (error) {
                        // Silently handle URL update errors
                        // Error is non-critical, user can continue
                      }
                      // Update selected address in global store
                      updatedSelectedAddress(addressToSelect, {
                        canApply: isCurrent,
                      }).catch(() => {
                        // Silently handle global store update errors
                        // Error is non-critical, address is still selected
                      });
                    }
                  })
                  .catch(() => {
                    // Silently handle address selection errors
                    // User can manually select address if needed
                  });
              } else {
                // No addresses remaining, clear selection and remove address_id from URL
                setSelectedAddressId("");
                try {
                  const newParams = new URLSearchParams(searchParams);
                  newParams.delete("address_id");
                  setSearchParams(newParams, { replace: true });
                } catch (error) {
                  // Silently handle URL update errors
                  // Error is non-critical, selection is still cleared
                }
              }
            })
            .catch(() => {
              if (!isCurrent()) return;
              // If fetching addresses fails, just clear selection
              setSelectedAddressId("");
              try {
                const newParams = new URLSearchParams(searchParams);
                newParams.delete("address_id");
                setSearchParams(newParams, { replace: true });
              } catch (urlError) {
                // Silently handle URL update errors
                // Error is non-critical, selection is still cleared
              }
            });
          
          showSnackbar(
            t("resource.common.address.address_deletion_success"),
            "success"
          );
        } else {
          fpi.executeGQL(CHECKOUT_LANDING, { includeBreakup: true, buyNow, id: cart_id });
          showSnackbar(
            t("resource.common.address.address_deletion_failure"),
            "error"
          );
          resetAddressState();
        }
      })
      .catch(() => {
        if (!isCurrent()) return;
        // Handle error gracefully
        showSnackbar(
          t("resource.common.address.address_deletion_failure"),
          "error"
        );
      });
  };

  const updateQuery = (key, value, options) => {
    const queryParamKey = key; // Replace with your desired query parameter key
    const queryParamValue = value; // Replace with your desired query parameter value

    const searchParameter = new URLSearchParams(location.search);
    const existingValue = searchParameter.get(queryParamKey);

    if (existingValue !== null) {
      // Key already exists, update the value
      searchParameter.set(queryParamKey, queryParamValue);
    } else {
      // Key doesn't exist, add the new query parameter
      searchParameter.append(queryParamKey, queryParamValue);
    }

    const updatedSearch = searchParameter.toString();
    if (updatedSearch === new URLSearchParams(location.search).toString())
      return;
    navigate(`${location.pathname}?${updatedSearch}`, options);
  };

  const selectAddress = async (
    id = "",
    addresses = null,
    shouldOpenShipment = true
  ) => {
    const isActive = guardCheckoutRequest();
    if (!isActive()) return;
    const customerBefore = getDeliveryCustomerIdentity(fpi);
    const selectionKey = requireConfirmation
      ? getDeliverySelectionKey(readDeliveryAddress(fpi, selectedAddress))
      : null;
    const addressList = addresses?.length > 0 ? addresses : allAddresses || [];

    // Ensure we extract ID string from id parameter (handle case where object might be passed)
    let idString = "";
    if (id) {
      idString = typeof id === "string" ? id : id?.id || "";
    }

    // Ensure selectedAddressId is a string, not an object
    const currentSelectedId =
      typeof selectedAddressId === "string"
        ? selectedAddressId
        : selectedAddressId?.id || "";

    const targetId = idString || currentSelectedId;
    let findAddress = addressList?.find((item) => item?.id === targetId);
    const finalAddressId = idString || findAddress?.id || targetId;

    // Final validation: ensure finalAddressId is a string
    const addressIdString =
      typeof finalAddressId === "string"
        ? finalAddressId
        : finalAddressId?.id || "";

    // Validate address ID before proceeding
    if (!addressIdString || typeof addressIdString !== "string") {
      showSnackbar(
        t("resource.common.address.address_selection_failure"),
        "error"
      );
      return;
    }

    if (
      addressUpdatePending.current &&
      pendingAddressId.current === addressIdString
    )
      return;
    const revision = ++selectionRevision.current;
    const isCurrent = () =>
      isActive() && selectionRevision.current === revision;
    const finishSelection = () => {
      if (!isCurrent()) return;
      addressUpdatePending.current = false;
      pendingAddressId.current = null;
      setIsShipmentLoading(false);
    };
    addressUpdatePending.current = true;
    pendingAddressId.current = addressIdString;
    setIsShipmentLoading(true);
    if (customerBefore !== "guest") {
      try {
        const customerAddresses = await loadCustomerDeliveryAddresses(
          fpi,
          addresses ? {} : { addressId: addressIdString }
        );
        if (!isCurrent()) return;
        if (!ownsDeliveryAddress(customerAddresses, addressIdString)) {
          setIsCartValid(false);
          finishSelection();
          showSnackbar(
            t("resource.common.address.choose_account_address"),
            "error"
          );
          return;
        }
        findAddress = customerAddresses.find(
          (address) => String(address?.id) === addressIdString
        );
      } catch {
        if (isCurrent()) setIsCartValid(false);
        finishSelection();
        if (isCurrent())
          showSnackbar(
            t("resource.common.address.address_load_failure"),
            "error"
          );
        return;
      }
    }

    const payload = {
      cartId: cart_id,
      buyNow,
      selectCartAddressRequestInput: {
        cart_id,
        id: addressIdString,
        billing_address_id: addressIdString,
      },
    };

    return fpi
      .executeGQL(SELECT_ADDRESS, payload)
      .then(async (res) => {
        if (!isCurrent()) return;
        if (res?.data?.selectAddress?.is_valid) {
          if (!requireConfirmation) {
            // Match release: show Order Summary with its loader as soon as the
            // address is validated, rather than waiting for every data request.
            initializedAddressKey.current =
              getInitializationKey(addressIdString);
            setSelectedAddressId(addressIdString);
            updateQuery("address_id", addressIdString, { replace: true });
            if (shouldOpenShipment) {
              setShowShipment(true);
              window.scrollTo({ top: 0, behavior: "smooth" });
            }
          }
          if (requireConfirmation) {
            if (!findAddress)
              throw new Error("Please choose a delivery address.");
            if (
              selectionKey !==
              getDeliverySelectionKey(readDeliveryAddress(fpi, selectedAddress))
            )
              return;
            const applied =
              isDeliveryAddressLocationCurrent(
                fpi,
                findAddress,
                countryDetails
              ) ||
              (await updatedSelectedAddress(findAddress, {
                canApply: isCurrent,
                checkPromise: false,
                refreshPage: false,
              }));
            if (
              !isCurrent() ||
              !applied ||
              String(readDeliveryAddress(fpi)?.id) !== addressIdString
            )
              return;
            initializedAddressKey.current =
              getInitializationKey(addressIdString);
            setSelectedAddressId(addressIdString);
            // Checkout owns the quote and shipment fetch after this navigation.
            // Do not fetch the same cart here before mounting that controller.
            updateQuery("address_id", addressIdString, {
              state: getCheckoutAddressState(fpi, {
                cartId: cart_id,
                addressId: addressIdString,
                buyNow,
                confirmed: true,
              }),
            });
            setAddressLoader(false);
            setInvalidAddressError(null);
            return;
          }
          if (
            !requireConfirmation &&
            !isDeliveryAddressLocationCurrent(fpi, findAddress, countryDetails)
          )
            await updatedSelectedAddress(findAddress, {
              canApply: isCurrent,
              checkPromise: false,
              refreshPage: false,
            }).catch(() => {});
          if (!isCurrent()) return;
          // Keep payment blocked until both the new quote and shipments are
          // ready. Order Summary displays its loader while these requests run.
          const cartRequest = fpi.executeGQL(CART_DETAILS, {
            cartId: cart_id,
            areaCode: findAddress?.area_code || findAddress?.pincode,
            buyNow,
            includeAllItems: true,
            includeBreakup: true,
            includeCodCharges: true,
          });
          // Both reads use the newly applied location and selected address.
          // They need not wait for one another.
          const shipmentRequest = fpi.executeGQL(FETCH_SHIPMENTS, {
            addressId: addressIdString,
            id: `${cart_id}`,
            buyNow,
          });
          const [refreshed, shipmentResponse] = await Promise.all([
            cartRequest,
            shipmentRequest,
          ]);
          if (!isCurrent()) return;
          if (refreshed?.errors?.length || !refreshed?.data?.cart)
            throw new Error(t("resource.common.error_message"));
          onCartUpdated?.(refreshed.data.cart);
          // Update selectedAddressId state to keep it in sync (ensure it's a string)
          initializedAddressKey.current = getInitializationKey(addressIdString);
          setSelectedAddressId(addressIdString);
          const details = shipmentResponse?.data?.cartShipmentDetails;
          setIsCartValid(!!details?.is_valid);
          if (!details?.is_valid)
            showSnackbar(
              details?.message ||
                shipmentResponse?.errors?.[0]?.message ||
                t("resource.common.error_message"),
              "error"
            );
          setAddressLoader(false);
          setInvalidAddressError(null);
        } else {
          setIsCartValid(false);
          const errorMessage =
            translateDynamicLabel(res?.data?.selectAddress?.message, t) ||
            res?.errors?.[0]?.message;

          // Only set error if we have a valid, meaningful error message (not a generic JS error)
          // Use utility function to validate error message
          if (isValidErrorMessage(errorMessage)) {
            setInvalidAddressError({
              id: addressIdString,
              message: errorMessage,
            });
          } else {
            // Clear any existing error if we get a generic JS error or invalid message
            setInvalidAddressError(null);
          }
        }
      })
      .catch((error) => {
        if (!isCurrent()) return;
        // Don't set invalidAddressError for network/query errors
        // Only set it for validation errors from the API
        // Network errors should be handled by showing a snackbar or other UI feedback
        setInvalidAddressError(null);
        showSnackbar(
          error?.message ||
            t("resource.common.address.address_selection_failure"),
          "error"
        );
        setIsCartValid(false);
        if (!requireConfirmation && shouldOpenShipment) setShowShipment(false);
      })
      .finally(finishSelection);
  };

  const onFailedGetCartShipmentDetails = async (requestedAddressId) => {
    const isCurrent = guardCheckoutRequest();
    if (!isCurrent()) return;
    // Ensure selectedAddressId is a string before using it
    let addressId =
      typeof requestedAddressId === "string" && requestedAddressId
        ? requestedAddressId
        : "";
    if (!addressId)
      addressId =
        typeof selectedAddressId === "string"
          ? selectedAddressId
          : selectedAddressId?.id || "";

    if (!addressId) {
      return;
    }

    const requestKey = getInitializationKey(addressId);
    const initialRequest = initialShipmentRequest?.current;
    const reuseInitialRequest =
      initialRequest?.identity === getDeliveryCustomerIdentity(fpi) &&
      String(initialRequest?.cartId) === String(cart_id) &&
      String(initialRequest?.addressId) === addressId &&
      initialRequest?.buyNow === buyNow;
    if (reuseInitialRequest) initialShipmentRequest.current = null;
    setIsCartValid(false);
    setIsShipmentLoading(true);
    const request = reuseInitialRequest
      ? initialRequest.promise
      : fpi.executeGQL(FETCH_SHIPMENTS, {
          addressId,
          id: `${cart_id}`,
          buyNow,
        });
    const response = await request.finally(() => {
      if (isCurrent()) setIsShipmentLoading(false);
    });
    if (
      !isCurrent() ||
      (initializedAddressKey.current &&
        initializedAddressKey.current !== requestKey)
    )
      return response;
    const details = response?.data?.cartShipmentDetails;
    setIsCartValid(!!details?.is_valid);
    if (!details?.is_valid)
      showSnackbar(
        details?.message ||
          response?.errors?.[0]?.message ||
          t("resource.common.error_message"),
        "error"
      );
    return response;
  };

  const removeQuery = (key) => {
    const queryParamKeyToRemove = key; // Replace with the query parameter key to remove

    const searchParam = new URLSearchParams(location.search);
    searchParam.delete(queryParamKeyToRemove);

    const updatedSearch = searchParam.toString();

    navigate(updatedSearch ? `?${updatedSearch}` : "");
  };

  function backToEdit() {
    removeQuery("address_id");
    setShowShipment(false);
    setShowPayment(false);
  }

  function showAddNewAddressModal() {
    // Mark that this is a user-initiated action (button click)
    isUserClickingAddNewAddress.current = true;
    isCountryChangedInNewAddressModal.current = false;
    setIssNewAddress(true);
    const currentAddress = readDeliveryAddress(fpi, selectedAddress);
    // After a storefront country change the delivery location still belongs
    // to the previous country; its region fields and postcode must not seed
    // the new country's form. Only typed contact details are kept.
    const isOtherCountryLocation =
      Boolean(currentAddress) &&
      !isDeliveryLocationInCountry(
        currentAddress,
        countryDetails,
        readLocationDetails(fpi, locationDetails)
      );
    setAddressItem(
      isOtherCountryLocation
        ? getDeliveryDraftContact(currentAddress)
        : getNewAddressFormSeed(
            currentAddress,
            currentAddress || defaultAddressItem,
            isCheckoutMap
          )
    );
    setModalTitle(t("resource.common.address.add_new_address"));
    // Clear editing country details so new address uses header country (countryDetails)
    setEditingAddressCountryDetails(null);
    setOpenModal(true);
    // Reset the flag after a short delay to allow useEffect to process it
    setTimeout(() => {
      isUserClickingAddNewAddress.current = false;
    }, 100);
  }

  function getLocality(posttype, postcode) {
    return fpi
      .executeGQL(LOCALITY, {
        locality: posttype,
        localityValue: `${postcode}`,
        country: countryDetailsForSchema?.iso2 || selectedCountry?.meta?.country_code || selectedCountry?.iso2,
      }, { skipStoreUpdate: true })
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
              t("resource.common.address.pincode_verification_failure")
          );
          data.showError = true;
          data.errorMsg =
            res?.errors?.[0]?.message ||
            t("resource.common.address.pincode_verification_failure");
          return data;
        }
      });
  }

  return {
    allAddresses,
    addressItem: seededAddressItem || defaultAddressItem,
    selectedAddressId,
    invalidAddressError,
    getDefaultAddress,
    getOtherAddress,
    isAddressLoading,
    addressLoader,
    modalTitle,
    openModal,
    isNewAddress,
    setOpenModal,
    setModalTitle,
    setAddressItem,
    setIssNewAddress,
    resetAddressState,
    handleModalClose,
    editAddress,
    addAddress,
    removeAddress,
    updateAddress,
    selectAddress,
    backToEdit,
    showAddNewAddressModal,
    setSelectedAddressId,
    getLocality,
    isInternationalShippingEnabled: isInternational,
    defaultFormSchema: formSchema,
    setI18nDetails: handleCountryChange,
    handleCountrySearch,
    getFilteredCountries,
    selectedCountry: selectedCountry || countryDetails,
    countryDetails: countryDetailsForSchema, // Use address country details when editing
    // Return country ISO for form key to force re-render when country changes
    formKey: countryDetailsForSchema?.iso2 || countryDetails?.iso2 || "default",
    onFailedGetCartShipmentDetails,
    isShipmentLoading,
    isAddressSelecting: isShipmentLoading,
    isCartValid,
    addressUpdatePending,
    isAddressDeliverable,
  };
};

export default useAddress;
