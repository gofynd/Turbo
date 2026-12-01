import { useState, useEffect, useMemo, useRef } from "react";
import {
  useGlobalStore,
  useGlobalTranslation,
  useNavigate,
} from "fdk-core/utils";
import { useSearchParams, useParams } from "react-router-dom";
import {
  CREDIT_NOTE_BALANCE,
  PAYMENT_AGG,
  PAYMENT_OPTIONS,
  SELECT_PAYMENT_MODE,
  UPDATE_CART_BREAKUP,
  VALID_UPI,
} from "../../../queries/checkoutQuery";
import { CHECKOUT_CART as SPLIT_CHECKOUT_CART } from "fdk-store/lib/store/utils/util";
import {
  numberWithCommas,
  isRunningOnClient,
  roundToDecimals,
  validateCheckoutQuantity,
} from "../../../helper/utils";
import {
  RESEND_OR_CANCEL_PAYMENT,
  CHECK_AND_UPDATE_PAYMENT_STATUS,
  CARD_DETAILS,
} from "../../../queries/paymentQuery";
import Loader from "../../../components/loader/loader";
import {
  LINK_PAYMENT_OPTIONS,
  CREATE_ORDER_PAYMENT_LINK,
  CREATE_PAYMENT_LINK,
} from "../../../queries/paymentLinkQuery";

import {
  CART_DETAILS,
  REMOVE_COUPON,
  VALIDATE_COUPON,
} from "../../../queries/cartQuery";
import { fetchCartDetails } from "../../cart/useCart";
import { useSnackbar } from "../../../helper/hooks";
import { shouldSkipDuplicatePaymentModeRoutesRequest } from "../../../helper/paymentModeRoutes";

function getSplitCreatePaymentOrder(response) {
  return (
    response?.payload?.data?.createPaymentOrder ||
    response?.payload?.data?.data?.createPaymentOrder ||
    response?.payload?.createPaymentOrder ||
    response?.data?.createPaymentOrder ||
    response?.data?.data?.createPaymentOrder ||
    response?.createPaymentOrder ||
    {}
  );
}

function getSplitCheckoutOrderId(response) {
  const createPaymentOrder = getSplitCreatePaymentOrder(response);
  const checkoutCart =
    response?.payload?.data?.checkoutCart ||
    response?.payload?.checkoutCart ||
    response?.data?.checkoutCart ||
    response?.checkoutCart ||
    {};
  const checkoutData = checkoutCart?.data || {};

  return (
    createPaymentOrder?.data?.order_id ||
    createPaymentOrder?.order_id ||
    checkoutCart?.order_id ||
    checkoutCart?.orderId ||
    checkoutCart?.cart?.order_id ||
    checkoutData?.order_id ||
    checkoutData?.merchant_order_id ||
    response?.payload?.data?.order_id ||
    response?.payload?.order_id ||
    response?.data?.order_id ||
    response?.order_id ||
    ""
  );
}

function getNumericSplitAmount(amount) {
  const numericAmount = Number(String(amount || "").replace(/[^\d.]/g, ""));

  return Number.isFinite(numericAmount) ? roundToDecimals(numericAmount, 2) : 0;
}

function isSplitPayValue(value) {
  return value === true || String(value).toLowerCase() === "true";
}

function getFirstDefinedValue(...values) {
  return values.find((value) => value !== undefined && value !== null);
}

function isSplitPaymentMode(paymentOption) {
  return (
    paymentOption?.name === "SPLIT" ||
    paymentOption?.code === "SPLIT" ||
    paymentOption?.merchant_code === "SPLIT"
  );
}

function getSplitPaymentOption(paymentOptionData) {
  return paymentOptionData?.payment_option?.find((option) => {
    return (
      isSplitPaymentMode(option) ||
      option?.list?.some((paymentOption) => isSplitPaymentMode(paymentOption))
    );
  });
}

function getSplitPaymentListItem(splitPaymentOption) {
  return (
    splitPaymentOption?.list?.find((paymentOption) =>
      isSplitPaymentMode(paymentOption)
    ) ||
    splitPaymentOption?.list?.[0] ||
    {}
  );
}

// Matches firestone's useViewport(0, 768) `isTablet` breakpoint, where COD is a
// confirm-modal flow rather than a persistent tab selection.
const PAYMENT_TABLET_MAX_WIDTH = 768;
// Upper bound on automatic retries of the stale-COD reset per mount, so a
// persistently failing request cannot turn into a request loop.
const MAX_STALE_COD_RESET_ATTEMPTS = 3;

// The cart only carries a COD charge while COD is the server-selected mode.
function getAppliedCodCharge(cartData) {
  const rawCodCharge = Number(cartData?.breakup_values?.raw?.cod_charge);
  if (Number.isFinite(rawCodCharge) && rawCodCharge > 0) {
    return rawCodCharge;
  }

  const display = cartData?.breakup_values?.display;
  const codChargeRow = Array.isArray(display)
    ? display.find((item) => ["cod_charge", "cod_charges"].includes(item?.key))
    : undefined;
  const displayCodCharge = Number(codChargeRow?.value);

  return Number.isFinite(displayCodCharge) && displayCodCharge > 0
    ? displayCodCharge
    : 0;
}

const SPLIT_ORDER_STORAGE_KEY = "splitPaymentOrderId";
const SPLIT_PAYMENT_EXPIRY_MESSAGE =
  "split payment transaction time limit has expired";
const SPLIT_ORDER_ID_ERROR_MARKERS = [
  SPLIT_PAYMENT_EXPIRY_MESSAGE,
  "order_id",
  "order id",
  "split order",
];
const SPLIT_ORDER_ID_RETRY_MARKERS = [
  "already reached",
  "expired",
  "invalid",
  "not found",
  "time limit",
  "timed out",
  "transaction",
];

function getFirstErrorMessage(errors) {
  if (!Array.isArray(errors)) {
    return "";
  }

  const error = errors.find((item) => item?.message || item?.details?.message);

  return error?.message || error?.details?.message || "";
}

function getSplitPaymentResponseMessages(response) {
  return [
    response?.payload?.message || response?.message,
    getFirstErrorMessage(response?.errors),
    getFirstErrorMessage(response?.payload?.errors),
    getFirstErrorMessage(response?.payload?.data?.errors),
    getFirstErrorMessage(response?.data?.errors),
    getFirstErrorMessage(response?.data?.data?.errors),
    response?.error?.message,
  ].filter(Boolean);
}

function getSplitPaymentErrorMessage(response) {
  return getSplitPaymentResponseMessages(response)[0] || "";
}

function isSplitPaymentOrderExpiredResponse(response) {
  return getSplitPaymentResponseMessages(response).some((message) =>
    isSplitPaymentOrderIdErrorMessage(message)
  );
}

function isSplitPaymentOrderIdErrorMessage(message) {
  const normalizedMessage = String(message || "").toLowerCase();

  if (!normalizedMessage) {
    return false;
  }

  if (normalizedMessage.includes(SPLIT_PAYMENT_EXPIRY_MESSAGE)) {
    return true;
  }

  const hasOrderIdMarker = SPLIT_ORDER_ID_ERROR_MARKERS.some((marker) =>
    normalizedMessage.includes(marker)
  );
  const hasRetryMarker = SPLIT_ORDER_ID_RETRY_MARKERS.some((marker) =>
    normalizedMessage.includes(marker)
  );

  return hasOrderIdMarker && hasRetryMarker;
}

const usePayment = (fpi) => {
  const { t } = useGlobalTranslation("translation");
  const paymentOption = useGlobalStore(fpi?.getters?.PAYMENT_OPTIONS);
  const paymentConfig = useGlobalStore(fpi?.getters?.AGGREGATORS_CONFIG);
  const bagData = useGlobalStore(fpi?.getters?.CART_ITEMS);
  const loggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const [selectedTab, setSelectedTab] = useState("");
  const skipNextCodResetRef = useRef(false);
  const paymentModeRequestsInFlightRef = useRef(0);
  const hasReconciledInitialPaymentModeRef = useRef(false);
  const staleCodResetAttemptedRef = useRef(false);
  const staleCodResetFailuresRef = useRef(0);
  const [staleCodRetryToken, setStaleCodRetryToken] = useState(0);
  const lastSeenSelectedTabRef = useRef("");
  const [isLoading, setIsLoading] = useState(false);
  const [isQrCodeLoading, setIsQrCodeLoading] = useState(false);
  const [isUPIError, setUPIError] = useState(false);
  const [showUpiRedirectionModal, setShowUpiRedirectionModal] = useState(false);
  const [partialPaymentOption, setPartialPaymentOption] = useState(undefined);
  const [breakUpValues, setBreakupValues] = useState([]);
  const [isPaymentLoading, setIsPaymentLoading] = useState(false);

  useEffect(() => {
    // Browser Back can restore the checkout with its pre-redirect loading state.
    const handlePageShow = (event) => {
      if (event.persisted) {
        setIsPaymentLoading(false);
      }
    };

    window.addEventListener("pageshow", handlePageShow);
    return () => window.removeEventListener("pageshow", handlePageShow);
  }, []);

  const [isCreditNoteApplied, setIsCreditNoteApplied] = useState(false);
  const cart = useGlobalStore(fpi.getters.CART) || {};

  const { user_id = "" } = useGlobalStore(fpi.getters.USER_DATA) || {};

  const [searchParams] = useSearchParams();
  const { id } = useParams();
  const cart_id = searchParams.get("id");
  const billing_address_id = searchParams.get("billing_address_id");
  const buyNow = JSON.parse(searchParams?.get("buy_now") || "false");
  const address_id = searchParams.get("address_id");
  const splitOrderIdFromParams =
    searchParams.get("split_order_id") || searchParams.get("order_id") || "";
  const isResumeSplitCheckout = isSplitPayValue(
    searchParams.get("resumeSplit")
  );
  const isSplitCodCheckoutFromParams = isSplitPayValue(
    searchParams.get("split_cod") || searchParams.get("splitCod")
  );
  const splitResumeAmount = getNumericSplitAmount(
    searchParams.get("remaining_amount") || searchParams.get("amount")
  );

  const disbaleCheckout = useGlobalStore(fpi?.getters?.SHIPMENTS);
  const customValue = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};
  const {
    checkoutSplitPaymentAmount = "",
    checkoutSplitCodPaymentActive = false,
    checkoutSplitPaymentOrderId = "",
    checkoutSplitPaymentRemainingAmount = "",
    checkoutSplitPaymentSelected = false,
    checkoutSplitPaymentUseRemainingAmount = false,
    shared_cart_staff_data = null,
    splitPay = false,
  } = customValue;
  const checkoutSplitPaymentRemainingValue = getNumericSplitAmount(
    checkoutSplitPaymentRemainingAmount
  );
  const resolvedSplitResumeAmount = isResumeSplitCheckout
    ? checkoutSplitPaymentRemainingValue || splitResumeAmount
    : splitResumeAmount;
  const resolvedSplitPaymentOrderId =
    checkoutSplitPaymentOrderId || splitOrderIdFromParams;
  const isCheckoutSplitPaymentSelected = isSplitPayValue(
    checkoutSplitPaymentSelected
  );
  const hasCheckoutSplitPaymentAmount = Boolean(
    String(checkoutSplitPaymentAmount || "").trim()
  );
  const splitPaymentOption = getSplitPaymentOption(paymentOption);
  const splitPaymentListItem = getSplitPaymentListItem(splitPaymentOption);
  const splitConfiguration =
    paymentOption?.payment_flows?.fynd?.split_configuration ||
    paymentOption?.paymentFlows?.fynd?.splitConfiguration ||
    splitPaymentOption?.payment_flows?.fynd?.split_configuration ||
    splitPaymentOption?.paymentFlows?.fynd?.splitConfiguration ||
    splitPaymentListItem?.payment_flows?.fynd?.split_configuration ||
    splitPaymentListItem?.paymentFlows?.fynd?.splitConfiguration ||
    splitPaymentListItem?.split_configuration ||
    splitPaymentListItem?.splitConfiguration ||
    {};
  const isSplitCodAvailable =
    !isResumeSplitCheckout &&
    isSplitPayValue(splitPaymentListItem?.is_split_cod_available ?? false);
  const isSplitPayEnabled =
    isSplitPayValue(splitPay) ||
    (isCheckoutSplitPaymentSelected && hasCheckoutSplitPaymentAmount);
  const isSplitCodPaymentActive = isSplitPayValue(
    checkoutSplitCodPaymentActive
  );
  const splitPaymentConfigForOrder = {
    ...(splitPaymentOption || {}),
    ...(splitPaymentListItem || {}),
    isSplitCodOrder: isSplitCodPaymentActive,
    isSplitCodAvailable,
    is_split_cod_available: isSplitCodAvailable,
  };
  const shouldUseSplitPaymentForCheckout = isSplitPayEnabled;
  const shouldHideCodOption =
    !isResumeSplitCheckout &&
    ((isSplitCodAvailable && isSplitCodPaymentActive) ||
      (!isSplitCodAvailable && isSplitPayEnabled));
  const { currentStep = null, validateCouponPayload } = useGlobalStore(
    fpi.getters.CUSTOM_VALUE
  );

  // Restore staff data from sessionStorage on mount if not already in store
  useEffect(() => {
    if (
      isRunningOnClient() &&
      !shared_cart_staff_data &&
      fpi?.custom?.setValue
    ) {
      try {
        const storedData = sessionStorage.getItem("shared_cart_staff_data");
        if (storedData) {
          const parsedData = JSON.parse(storedData);
          // Only restore if we have valid data
          if (
            parsedData &&
            (parsedData.ordering_store || parsedData.selected_staff)
          ) {
            fpi.custom.setValue("shared_cart_staff_data", parsedData);
          }
        }
      } catch (error) {
        // Silently fail if sessionStorage is unavailable or data is corrupted
      }
    }
  }, [fpi, shared_cart_staff_data]);

  useEffect(() => {
    if (!splitOrderIdFromParams || checkoutSplitPaymentOrderId) {
      return;
    }

    fpi.custom.setValue("checkoutSplitPaymentOrderId", splitOrderIdFromParams);
  }, [checkoutSplitPaymentOrderId, fpi, splitOrderIdFromParams]);

  // Helper function to build staff data payload (only includes if data exists and is valid)
  const getStaffPayload = () => {
    if (!shared_cart_staff_data) {
      return {};
    }

    const payload = {};

    // Only include ordering_store if it's a valid string/number
    if (
      shared_cart_staff_data.ordering_store !== null &&
      shared_cart_staff_data.ordering_store !== undefined &&
      shared_cart_staff_data.ordering_store !== ""
    ) {
      payload.ordering_store = shared_cart_staff_data.ordering_store;
    }

    // Only include staff if selected_staff is valid
    if (
      shared_cart_staff_data.selected_staff !== null &&
      shared_cart_staff_data.selected_staff !== undefined &&
      shared_cart_staff_data.selected_staff !== ""
    ) {
      payload.staff = {
        _id: shared_cart_staff_data?.selected_staff,
        employee_code: shared_cart_staff_data?.employee_code || "",
        first_name: shared_cart_staff_data?.first_name || "",
        last_name: shared_cart_staff_data?.last_name || "",
        user: shared_cart_staff_data?.user || "",
      };
    }

    return payload;
  };

  const [errorMessage, setErrorMessage] = useState("");
  const [linkPaymentOptions, setLinkPaymentOptions] = useState([]);
  const [linkDataOption, setLinkDataOption] = useState([]);
  const [enableLinkPaymentOption, setEnableLinkPaymentOption] = useState(false);
  const [paymentLinkData, setPaymentLinkData] = useState([]);
  const [isApiLoading, setIsApiLoading] = useState(true);
  const [creditUpdating, setCreditUpdating] = useState(false);
  const [mopSelectionLoading, setMopSelectionLoading] = useState(false);
  const { showSnackbar } = useSnackbar();
  const navigate = useNavigate();
  const { isCouponValid = true } = useGlobalStore(fpi.getters.CUSTOM_VALUE);

  function persistSplitPaymentOrderId(orderId = "") {
    const normalizedOrderId = String(orderId || "").trim();

    fpi.custom.setValue("checkoutSplitPaymentOrderId", normalizedOrderId);

    if (!isRunningOnClient()) {
      return;
    }

    try {
      if (normalizedOrderId) {
        sessionStorage.setItem(SPLIT_ORDER_STORAGE_KEY, normalizedOrderId);
      } else {
        sessionStorage.removeItem(SPLIT_ORDER_STORAGE_KEY);
      }
    } catch (error) {
      // Ignore storage failures and keep the in-memory custom state as source.
    }
  }

  const handleIsQrCodeLoading = (value) => {
    setIsQrCodeLoading(value);
  };

  const PAYMENT_OPTIONS_SVG = {
    CARD: "card-payment",
    WL: "wallet",
    UPI: "upi",
    NB: "nb",
    CARDLESS_EMI: "emi",
    PL: "pay-later",
    COD: "cod",
  };
  const PAYMENT_OPTIONS_ICON = {
    CARD: require("../../../assets/images/card-payment-icon.png"),
    WL: require("../../../assets/images/wallet-icon.png"),
    UPI: require("../../../assets/images/upi-icon.png"),
    NB: require("../../../assets/images/nb-icon.png"),
    CARDLESS_EMI: require("../../../assets/images/emi-icon.png"),
    PL: require("../../../assets/images/pay-later-icon.png"),
  };

  const selectPaymentMode = async (payload) => {
    // Counted synchronously so same-commit effects can see an in-flight call.
    paymentModeRequestsInFlightRef.current += 1;
    try {
      setMopSelectionLoading(true);
      const response = await fpi.executeGQL(SELECT_PAYMENT_MODE, {
        id: cart_id,
        buyNow,
        updateCartPaymentRequestInput: payload,
      });

      const displayValues =
        response?.data?.selectPaymentMode?.breakup_values?.display ?? [];
      setBreakupValues(displayValues);
      if (!isCouponValid && bagData?.breakup_values?.coupon?.uid) {
        const isCouponRemoved = await fpi.executeGQL(REMOVE_COUPON, {
          buyNow,
          removeCouponId: bagData.breakup_values.coupon.uid.toString(),
        });
        if (isCouponRemoved?.data?.removeCoupon?.success)
          showSnackbar(
            t("resource.cart.coupon_removed_successfully"),
            "success"
          );
      }
      const cartPayload = {
        buyNow,
        includeAllItems: true,
        includeBreakup: true,
        includeCodCharges: true,
      };
      const cartResponse = await fpi?.executeGQL?.(CART_DETAILS, cartPayload);
      return { response, cartResponse };
    } catch (error) {
      console.error("selectPaymentMode failed", error);
    } finally {
      paymentModeRequestsInFlightRef.current = Math.max(
        paymentModeRequestsInFlightRef.current - 1,
        0
      );
      setMopSelectionLoading(false);
    }
  };

  // COD is the only mode written to the cart on tab selection, and firestone
  // only clears it when the tab changes away from COD within one mount. After
  // a remount (e.g. Home -> Checkout) the cart still holds COD + its charge
  // while the UI defaults to the first option. Reconcile once per mount:
  // desktop restores the COD tab; tablet/mobile (where COD is a confirm modal)
  // clears the stale COD so the charge leaves the price summary.
  const appliedCodCharge = getAppliedCodCharge(bagData);
  const isServerCodApplied = appliedCodCharge > 0;
  const codPaymentOption = paymentOption?.payment_option?.find(
    (option) => option?.name === "COD"
  );
  useEffect(() => {
    const previousSelectedTab = lastSeenSelectedTabRef.current;
    lastSeenSelectedTabRef.current = selectedTab;

    if (!isServerCodApplied || selectedTab === "COD") {
      staleCodResetAttemptedRef.current = false;
      staleCodResetFailuresRef.current = 0;
    }

    // Leaving COD within this mount is reset by firestone's own tab effect
    // (or deliberately skipped via shouldSkipNextCodReset); never add a second.
    if (previousSelectedTab === "COD" && selectedTab !== "COD") {
      staleCodResetAttemptedRef.current = true;
    }

    if (
      enableLinkPaymentOption ||
      id ||
      isResumeSplitCheckout ||
      currentStep !== 2 ||
      !Array.isArray(paymentOption?.payment_option) ||
      !selectedTab
    ) {
      return;
    }

    const isInitialReconcile = !hasReconciledInitialPaymentModeRef.current;
    hasReconciledInitialPaymentModeRef.current = true;

    if (!isServerCodApplied || selectedTab === "COD") {
      return;
    }

    const isDesktopViewport =
      isRunningOnClient() && window.innerWidth > PAYMENT_TABLET_MAX_WIDTH;

    if (
      isInitialReconcile &&
      isDesktopViewport &&
      codPaymentOption &&
      !shouldHideCodOption &&
      !isSplitPayEnabled
    ) {
      // Mirror selectMop("COD") so the place-order coupon check uses COD.
      const codSubMop =
        codPaymentOption?.list?.find((item) => item?.code === "COD") ||
        codPaymentOption?.list?.[0];
      fpi.custom.setValue("validateCouponPayload", {
        id: cart_id,
        addressId: address_id,
        paymentMode: "COD",
        aggregatorName: codSubMop?.aggregator_name,
        paymentIdentifier: codSubMop?.code ?? "",
        merchantCode: codSubMop?.merchant_code,
      });
      setSelectedTab("COD");
      return;
    }

    // In-flight guard: never race another payment-mode request.
    if (
      staleCodResetAttemptedRef.current ||
      paymentModeRequestsInFlightRef.current > 0
    ) {
      return;
    }

    if (staleCodResetFailuresRef.current >= MAX_STALE_COD_RESET_ATTEMPTS) {
      return;
    }

    // Set synchronously so a re-run in the same commit cannot fire a second
    // reset; cleared again below if this one does not land.
    staleCodResetAttemptedRef.current = true;
    selectPaymentMode({
      id: cart_id,
      address_id,
      payment_mode: "",
      aggregator_name: "",
    }).then((result) => {
      // executeGQL resolves with `errors` rather than rejecting, and
      // selectPaymentMode resolves undefined when it catches, so both count.
      const response = result?.response;
      if (!response?.errors?.length && response?.data?.selectPaymentMode) {
        return;
      }

      // The cart may still hold COD and its charge. Allow another attempt and
      // force a re-run, which re-checks every condition (tab, COD charge,
      // in-flight requests) against the refreshed cart before retrying.
      staleCodResetAttemptedRef.current = false;
      staleCodResetFailuresRef.current += 1;
      if (staleCodResetFailuresRef.current >= MAX_STALE_COD_RESET_ATTEMPTS) {
        showSnackbar(t("resource.common.error_message"), "error");
        return;
      }
      setStaleCodRetryToken((token) => token + 1);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    staleCodRetryToken,
    selectedTab,
    isServerCodApplied,
    paymentOption,
    currentStep,
    shouldHideCodOption,
    isSplitPayEnabled,
    enableLinkPaymentOption,
    isResumeSplitCheckout,
    mopSelectionLoading,
  ]);

  useEffect(() => {
    fpi.executeGQL(PAYMENT_AGG);
  }, [fpi]);

  const getLinkOrderDetails = async () => {
    try {
      setIsApiLoading(true);
      const OrderRes = await fpi.executeGQL(CREATE_PAYMENT_LINK, {
        paymentLinkId: id,
      });
      setPaymentLinkData(OrderRes?.data?.paymentLinkDetail?.payment_link);
    } catch (error) {
      console.log(error, "error in getLinkOrderDetails");
    } finally {
      setIsApiLoading(false);
    }
  };

  const linkPaymentModeOptions = async () => {
    try {
      setIsLoading(true);
      setEnableLinkPaymentOption(true);
      const res = await fpi.executeGQL(LINK_PAYMENT_OPTIONS, {
        paymentLinkId: id,
      });
      setLinkPaymentOptions(
        res?.data?.payment?.payment_mode_routes_payment_link?.payment_options
          ?.payment_option
      );
      setLinkDataOption(
        res?.data?.payment?.payment_mode_routes_payment_link?.payment_options
      );
    } catch (error) {
      console.log(error, "error");
    } finally {
      setIsLoading(false);
    }
  };
  useEffect(() => {
    if (linkPaymentOptions?.length > 0) {
      setSelectedTab(linkPaymentOptions[0]?.name);
    }
  }, [linkPaymentOptions]);

  const getCurrencySymbol = (() => bagData?.currency?.symbol || "₹")();

  function getQueryParams() {
    const queryParams = {};
    for (const [key, value] of searchParams.entries()) {
      queryParams[key] = value;
    }
    if (isSplitPayEnabled) {
      queryParams.splitPay = "true";
    } else {
      delete queryParams.splitPay;
    }
    return queryParams;
  }

  const getTotalValue = () => {
    // Implement the logic to calculate the total value
    if (enableLinkPaymentOption) {
      return paymentLinkData?.amount;
    }
    if (
      isSplitPayEnabled &&
      resolvedSplitPaymentOrderId &&
      resolvedSplitResumeAmount
    ) {
      return resolvedSplitResumeAmount;
    }
    const totalObj = bagData?.breakup_values?.display?.find(
      (item) => item.key === "total"
    );
    return totalObj?.value;
  };
  const createSplitOrder = async ({ amount, splitPaymentConfig = {} } = {}) => {
    const splitAmount = getNumericSplitAmount(amount);
    const resolvedCartId =
      cart_id ||
      splitPaymentConfig?.cart_id ||
      splitPaymentConfig?.cartId ||
      bagData?.id ||
      cart?.id;
    const resolvedAddressId =
      address_id ||
      splitPaymentConfig?.address_id ||
      splitPaymentConfig?.addressId ||
      customValue?.selectedAddress?.id;
    const resolvedBillingAddressId =
      billing_address_id ||
      splitPaymentConfig?.billing_address_id ||
      splitPaymentConfig?.billingAddressId ||
      resolvedAddressId;

    if (!resolvedCartId || !resolvedAddressId) {
      return null;
    }

    const splitMode =
      splitPaymentConfig?.payment_mode ||
      splitPaymentConfig?.paymentMode ||
      splitPaymentConfig?.code ||
      splitPaymentConfig?.name ||
      "SPLIT";
    const aggregator =
      splitPaymentConfig?.aggregator ||
      splitPaymentConfig?.aggregator_name ||
      splitPaymentConfig?.aggregatorName ||
      "Fynd";
    const merchantCode =
      splitPaymentConfig?.merchant_code ||
      splitPaymentConfig?.merchantCode ||
      splitMode;
    const paymentIdentifier =
      splitPaymentConfig?.payment_identifier ||
      splitPaymentConfig?.paymentIdentifier ||
      splitMode;
    const isSplitCodOrder =
      isSplitPayValue(splitPaymentConfig?.isSplitCodOrder) ||
      isSplitPayValue(splitPaymentConfig?.is_split_cod_order);
    const configuredPaymentMethods = Array.isArray(
      splitPaymentConfig?.payment_methods
    )
      ? splitPaymentConfig.payment_methods
      : [];
    const appliedCreditNoteOption =
      partialPaymentOption?.list?.find((option) =>
        isSplitPayValue(option?.balance?.is_applied)
      ) ||
      partialPaymentOption?.list?.[0] ||
      {};
    const storeCreditBreakup = Array.isArray(breakUpValues)
      ? breakUpValues.find((item) => item?.key === "store_credit")?.value
      : (breakUpValues?.store_credit ??
        bagData?.breakup_values?.display?.find(
          (item) => item?.key === "store_credit"
        )?.value);
    const storeCreditBreakupAmount = getNumericSplitAmount(storeCreditBreakup);
    const isCreditNoteAppliedForSplit =
      isSplitPayValue(splitPaymentConfig?.isCreditNoteApplied) ||
      isSplitPayValue(splitPaymentConfig?.is_credit_note_applied) ||
      isSplitPayValue(customValue?.creditNoteApplied) ||
      isSplitPayValue(isCreditNoteApplied) ||
      storeCreditBreakupAmount > 0 ||
      partialPaymentOption?.list?.some((option) =>
        isSplitPayValue(option?.balance?.is_applied)
      );
    const configuredCreditNoteAmount = getNumericSplitAmount(
      splitPaymentConfig?.creditNoteAmount ??
        splitPaymentConfig?.credit_note_amount
    );
    const creditNoteAmount =
      storeCreditBreakupAmount ||
      configuredCreditNoteAmount ||
      getNumericSplitAmount(
        appliedCreditNoteOption?.balance?.account?.redeemable_balance?.amount
      );
    const currentSplitPaymentMethod = {
      mode: splitMode,
      name: splitMode,
      payment: "required",
      payment_meta: {
        merchant_code: merchantCode,
        payment_gateway: aggregator,
        payment_identifier: paymentIdentifier,
      },
    };
    const creditNoteMode =
      partialPaymentOption?.name ||
      appliedCreditNoteOption?.mode ||
      appliedCreditNoteOption?.name ||
      "CREDITNOTE";
    const creditNotePaymentIdentifier =
      appliedCreditNoteOption?.payment_identifier ||
      appliedCreditNoteOption?.code ||
      creditNoteMode;
    const creditNotePayment = {
      amount: creditNoteAmount,
      mode: creditNoteMode,
      name: creditNoteMode,
      payment: "blocked",
      payment_identifier: creditNotePaymentIdentifier,
      payment_meta: {
        merchant_code: appliedCreditNoteOption?.merchant_code || creditNoteMode,
        payment_gateway:
          appliedCreditNoteOption?.aggregator_name || "creditnote",
        payment_identifier: creditNotePaymentIdentifier,
      },
    };
    const paymentMethods = isCreditNoteAppliedForSplit
      ? [
          ...(configuredPaymentMethods.length
            ? configuredPaymentMethods
            : [currentSplitPaymentMethod]),
          ...(configuredPaymentMethods.some(
            (method) =>
              method?.mode === creditNoteMode || method?.name === creditNoteMode
          )
            ? []
            : [creditNotePayment]),
        ]
      : configuredPaymentMethods;
    const checkoutParams = new URLSearchParams({
      id: resolvedCartId,
      address_id: resolvedAddressId,
      failed: "true",
    });
    const successParams = new URLSearchParams(
      isSplitCodOrder
        ? {
            splitPay: "true",
            split_cod: "true",
          }
        : {
            splitPay: "true",
          }
    );

    if (isSplitCodOrder) {
      successParams.set("split_cod", "true");
      checkoutParams.set("splitPay", "true");
      checkoutParams.set("split_cod", "true");
    }

    const successCallbackUrl = `${window.location.origin}/cart/order-status?${successParams.toString()}`;
    const failureCallbackUrl = `${window.location.origin}/cart/checkout?${checkoutParams.toString()}`;
    const staffPayload = getStaffPayload();
    const shouldUseDirectSplitCheckout =
      isCreditNoteAppliedForSplit && paymentMethods.length > 0;
    if (!shouldUseDirectSplitCheckout && !fpi?.payment?.createSplitOrder) {
      showSnackbar(
        "TypeError: fpi.payment.createSplitOrder is not a function",
        "error"
      );
      return null;
    }

    if (shouldUseDirectSplitCheckout && !fpi?.executeGQL) {
      showSnackbar(t("resource.common.error_message"), "error");
      return null;
    }

    try {
      setIsPaymentLoading(true);
      const response = shouldUseDirectSplitCheckout
        ? await fpi.executeGQL(SPLIT_CHECKOUT_CART, {
            cartCheckoutDetailRequestInput: {
              id: resolvedCartId,
              address_id: resolvedAddressId,
              billing_address_id: resolvedBillingAddressId,
              aggregator,
              payment_mode: splitMode,
              callback_url: successCallbackUrl,
              failure_callback_url: failureCallbackUrl,
              payment_methods: paymentMethods,
              ...staffPayload,
            },
            ...(buyNow ? { buyNow } : {}),
          })
        : await fpi.payment.createSplitOrder({
            cart_id: resolvedCartId,
            ...(splitAmount ? { amount: splitAmount } : {}),
            payment_mode: splitMode,
            address_id: resolvedAddressId,
            billing_address_id: resolvedBillingAddressId,
            aggregator_name: aggregator,
            payment_identifier: paymentIdentifier,
            merchant_code: merchantCode,
            payment: {
              payment_meta: {
                merchant_code: merchantCode,
                payment_gateway: aggregator,
                payment_identifier: paymentIdentifier,
              },
            },
            paymentflow: {
              merchant_code: merchantCode,
              payment_gateway: aggregator,
              payment_identifier: paymentIdentifier,
            },
            ...(paymentMethods.length
              ? { payment_methods: paymentMethods }
              : {}),
            success_callback_url: successCallbackUrl,
            failure_callback_url: failureCallbackUrl,
            ...staffPayload,
          });
      const splitCheckoutCart =
        response?.payload?.data?.checkoutCart ||
        response?.payload?.checkoutCart ||
        response?.data?.checkoutCart ||
        response?.checkoutCart ||
        {};

      if (
        shouldUseDirectSplitCheckout &&
        splitCheckoutCart?.success === false
      ) {
        throw response;
      }

      const orderId = getSplitCheckoutOrderId(response);

      if (orderId) {
        persistSplitPaymentOrderId(orderId);
      }

      return {
        orderId,
        response,
      };
    } catch (error) {
      console.error("Error creating split order:", error);
      return null;
    } finally {
      setIsPaymentLoading(false);
    }
  };
  const selectedTabData = enableLinkPaymentOption
    ? linkPaymentOptions?.find((optn) =>
        getTotalValue?.() === 0
          ? optn.name === "PP" || optn.name === "COD"
          : optn.name === selectedTab
      ) || (selectedTab === "Other" ? otherOptions()?.[0] : undefined)
    : paymentOption?.payment_option?.find((optn) =>
        getTotalValue?.() === 0
          ? optn.name === "PP" || optn.name === "COD"
          : optn.name === selectedTab
      ) || (selectedTab === "Other" ? otherOptions()?.[0] : undefined);

  const selectedUPIData = enableLinkPaymentOption
    ? linkPaymentOptions?.filter((optn) => optn.name === "UPI")[0]?.list[0]
    : paymentOption?.payment_option?.filter((optn) => optn.name === "UPI")[0]
        ?.list[0];
  const selectedQrData = enableLinkPaymentOption
    ? linkPaymentOptions?.filter((optn) => optn.name === "QR")[0]?.list[0]
    : paymentOption?.payment_option?.filter((optn) => optn.name === "QR")[0]
        ?.list[0];

  const selectedNewCardData = enableLinkPaymentOption
    ? linkPaymentOptions?.find((optn) => optn.name === "CARD")
    : paymentOption?.payment_option?.find((optn) => optn.name === "CARD");

  const getUPIIntentApps = async () => {
    const upiIntentPayload = {
      payment: { ...selectedUPIData },
      paymentflow: paymentOption?.aggregator_details?.find(
        (item) => item.aggregator_key === selectedUPIData?.aggregator_name
      ),
      aggregator_name: selectedUPIData?.aggregator_name,
      queryParams: getQueryParams(),
    };
    try {
      const res = await fpi.payment.getSupportedUpiIntentApps(upiIntentPayload);
      return res.payload;
    } catch (err) {
      console.log(err);
    }
  };

  const validateCardDetails = async (parentEl, element, callback) => {
    const cardPayload = {
      payment: { ...selectedNewCardData },
      paymentflow: paymentOption?.aggregator_details?.find(
        (item) => item.aggregator_key === selectedNewCardData?.aggregator_name
      ),
      inputType: "number",
      aggregator_name: selectedNewCardData?.aggregator_name,
      options: {
        parentEl,
        element,
      },
      callback,
    };
    try {
      await fpi.payment.validateCardDetails(cardPayload);
    } catch (err) {
      console.log(err);
    }
  };

  const cardDetails = async (cardNumber) => {
    const res = await fpi.executeGQL(CARD_DETAILS, {
      cardInfo: cardNumber,
      aggregator: selectedNewCardData.aggregator_name,
    });
    return res;
  };

  const validateCoupon = async (payload) => {
    const res = await fpi.executeGQL(VALIDATE_COUPON, payload);
    fpi.custom.setValue(
      "isCouponValid",
      res?.data?.validateCoupon?.coupon_validity?.valid
    );
    return res;
  };

  function addParamsToLocation(params) {
    // Get the current URL
    const currentUrl = window?.location?.href;
    // Remove the query parameters
    const urlWithoutQueryParams = currentUrl.split("?")[0];
    window?.history.pushState(
      {},
      null,
      `${urlWithoutQueryParams}?${Object.keys(params)
        .map(
          (key) =>
            `${encodeURIComponent(key)}=${encodeURIComponent(params[key])}`
        )
        .join("&")}`
    );
  }

  function orderBy(collection, iterates, orders) {
    if (!Array.isArray(collection) || collection.length === 0) {
      return [];
    }
    return [...collection].sort((a, b) => {
      for (let i = 0; i < iterates.length; i += 1) {
        const iteratee = iterates[i];
        const order = orders && orders[i] === "desc" ? -1 : 1;

        const aValue =
          typeof iteratee === "function" ? iteratee(a) : a?.[iteratee];
        const bValue =
          typeof iteratee === "function" ? iteratee(b) : b?.[iteratee];

        if (aValue < bValue) {
          return -1 * order;
        }
        if (aValue > bValue) {
          return 1 * order;
        }
      }

      return 0;
    });
  }

  const storeCreditApplied = useMemo(() => {
    const isApplied = partialPaymentOption?.list?.some(
      (option) => option?.balance?.is_applied
    );
    const isFullyApplied = isApplied && !getTotalValue();
    const PriceBreakup = bagData?.breakup_values?.display ?? null;
    if (PriceBreakup?.length > 0) {
      const obj = {};
      for (let i = 0; i < PriceBreakup.length; i++) {
        obj[PriceBreakup[i].key] = PriceBreakup[i].value;
      }
      setBreakupValues(obj);
    }
    return {
      isApplied,
      isFullyApplied,
    };
  }, [partialPaymentOption, bagData]);

  const getCurrentModeOfPayment = (payload, currentSelection, vpa) => {
    return {
      mode: payload.payment_mode,
      name: payload.payment_mode,
      payment: "required",
      payment_meta: {
        merchant_code: currentSelection?.merchant_code ?? "",
        payment_gateway: currentSelection?.aggregator_name,
        payment_identifier: vpa || currentSelection?.code || "",
      },
    };
  };
  const storeCreditRecoveryRef = useRef({ running: false, pending: false });

  const recoverUnavailableStoreCredit = async () => {
    if (storeCreditRecoveryRef.current.running) return true;
    const paymentOptions = paymentOption?.payment_option;
    const storeCreditAmount = bagData?.breakup_values?.display?.find(
      (item) => item.key === "store_credit"
    )?.value;
    const hasAppliedStoreCredit = Math.abs(Number(storeCreditAmount) || 0) > 0;
    const shouldRemoveCredit =
      !enableLinkPaymentOption &&
      hasAppliedStoreCredit &&
      Array.isArray(paymentOptions) &&
      !paymentOptions.some(
        (option) => option?.name === "CREDITNOTE" && option?.list?.length > 0
      );
    if (!shouldRemoveCredit && !storeCreditRecoveryRef.current.pending) return false;

    storeCreditRecoveryRef.current = { running: true, pending: true };
    setCreditUpdating(true);
    setIsPaymentLoading(true);
    try {
      const removal = await fpi.executeGQL(UPDATE_CART_BREAKUP, {
        b: true,
        buyNow,
        id: cart_id,
        updateCartBreakupRequestInput: { store_credit: false },
      });
      if (removal?.errors?.length || !removal?.data?.updateCartBreakup) {
        throw new Error("Store credit removal failed");
      }

      const refreshed = await fetchCartDetails(fpi, { buyNow });
      const cart = refreshed?.data?.cart;
      const display = cart?.breakup_values?.display;
      if (
        refreshed?.errors?.length ||
        !Array.isArray(display) ||
        !display.some((item) => item.key === "total") ||
        Math.abs(Number(display.find((item) => item.key === "store_credit")?.value) || 0) > 0
      ) {
        throw new Error("Unable to refresh cart after removing store credit");
      }
      await refreshPaymentOptionsFromCart(cart, true);
      setIsCreditNoteApplied(false);
      fpi.custom.setValue("creditNoteApplied", false);
      setPartialPaymentOption(undefined);
      setSelectedTab("");
      storeCreditRecoveryRef.current.pending = false;
      showSnackbar(
        t("resource.checkout.store_credit_unavailable"),
        "success"
      );
    } catch (error) {
      showSnackbar(t("resource.checkout.store_credit_recovery_failed"), "error");
    } finally {
      storeCreditRecoveryRef.current.running = false;
      setCreditUpdating(false);
      setIsPaymentLoading(false);
    }
    return true;
  };

  const proceedToPay = async (mode, paymentPayload = {}) => {
    if (await recoverUnavailableStoreCredit()) return;

    const {
      selectedCard,
      selectedCardCvv,
      selectedCardData,
      isCardSecure,
      selectedCardless,
      selectedPayLater,
      selectedWallet,
      selectedNB,
      vpa,
      selectedOtherPayment,
      selectedUpiIntentApp,
      splitPaymentAmount,
      splitPaymentOrderId,
      forceSplitCodPayment,
      upiSaveForLaterChecked,
      // Optional (theme-template): told the order id as soon as a payment-link
      // UPI order exists, so "Cancel payment" can enable before the gateway
      // hand-off returns. Payment links never emit order.checkedout.
      onUpiOrderCreated,
    } = paymentPayload;
    const shouldForceSplitCodPayment = isSplitPayValue(forceSplitCodPayment);

    const MODES_WITHOUT_PAYMENT_CHECK = [
      "QR",
      "COD",
      "newCARD",
      "CREDITNOTE",
      "PP",
    ];

    const hasValidPayment = [
      selectedCardless,
      selectedPayLater,
      selectedWallet,
      selectedNB,
      vpa,
      selectedOtherPayment,
      selectedUpiIntentApp,
      upiSaveForLaterChecked,
      selectedCard,
      selectedCardData,
    ].some((method) => method && Object.keys(method).length > 0);

    if (!hasValidPayment && !MODES_WITHOUT_PAYMENT_CHECK.includes(mode)) {
      showSnackbar(t("resource.common.select_payment_option"), "error");
      return;
    }

    if (disbaleCheckout?.message) return;

    const { store_credit, total } = breakUpValues;

    const isStoreCreditApplied =
      Math.abs(store_credit) > 0 &&
      Math.abs(total) > 0 &&
      storeCreditApplied?.isApplied;

    const storeCreditPayment = {
      mode: partialPaymentOption?.name,
      name: partialPaymentOption?.name,
      payment: "blocked",
      payment_identifier: partialPaymentOption?.name,
      payment_meta: {
        merchant_code: partialPaymentOption?.name,
        payment_gateway: partialPaymentOption?.list[0]?.aggregator_name,
        payment_identifier: partialPaymentOption?.name,
      },
      amount: roundToDecimals(Math.abs(Number(store_credit) || 0), 2),
    };

    // --- Helpers ---

    const getPaymentflow = (aggregatorName, options = paymentOption) =>
      options?.aggregator_details?.find(
        (item) => item.aggregator_key === aggregatorName
      );

    const getLinkPaymentflow = (aggregatorName) =>
      linkDataOption?.aggregator_details?.find(
        (item) => item.aggregator_key === aggregatorName
      );

    const buildLinkOrderPayload = (selected, modeOverride = mode) => ({
      createOrderUserRequestInput: {
        currency: "INR",
        payment_link_id: id,
        failure_callback_url: `${window.location.origin}/payment/link`,
        success_callback_url: `${window.location.origin}/order-tracking`,
        payment_methods: {
          meta: {
            merchant_code: selected.merchant_code ?? "",
            payment_gateway: selected.aggregator_name ?? "",
            payment_identifier: selected.code ?? "",
          },
          mode: modeOverride,
          name: selected.name,
        },
      },
    });

    const createLinkOrder = async (selected, modeOverride) => {
      const res = await fpi.executeGQL(
        CREATE_ORDER_PAYMENT_LINK,
        buildLinkOrderPayload(selected, modeOverride)
      );
      if (res?.errors?.length > 0) {
        showSnackbar(
          t(res?.errors?.[0].message || "resource.common.error_message"),
          "error"
        );
      }
      return res?.data?.createOrderHandlerPaymentLink;
    };

    const baseLinkCheckoutPayload = (selected, modeOverride = mode) => ({
      ...linkDataOption,
      merchant_code: selected.merchant_code ?? "",
      payment_gateway: selected.aggregator_name ?? "",
      aggregator_name: selected.aggregator_name ?? "",
      payment_identifier: selected.code ?? "",
      payment_mode: modeOverride,
      name: selected.name,
      queryParams: getQueryParams(),
      ...getStaffPayload(),
      enableLinkPaymentOption,
      paymentflow: getLinkPaymentflow(selected.aggregator_name),
    });

    const baseCheckoutPayload = (selected, modeOverride = mode) => ({
      payment_mode: modeOverride,
      address_id,
      billing_address_id: address_id,
      aggregator_name: selected.aggregator_name,
      payment_identifier: selected.code ?? "",
      merchant_code: selected.merchant_code ?? "",
      payment: selected,
      paymentflow: getPaymentflow(selected.aggregator_name),
      ...getStaffPayload(),
      buy_now: buyNow,
    });

    const isCodModeSelected = () => {
      const selectedModes = [
        mode,
        selectedTabData?.name,
        selectedTabData?.code,
        selectedTabData?.display_name,
        selectedTabData?.payment_mode,
        selectedTabData?.payment_mode_id,
      ].map((item) => String(item || "").toUpperCase());

      return selectedModes.some(
        (item) =>
          item === "COD" ||
          item.includes("CASH ON DELIVERY") ||
          item.includes("CASH_ON_DELIVERY")
      );
    };
    const getSplitPayAmount = () => {
      const overrideSplitAmount = getNumericSplitAmount(splitPaymentAmount);

      if (overrideSplitAmount) {
        return overrideSplitAmount;
      }

      const enteredSplitAmount = getNumericSplitAmount(
        checkoutSplitPaymentAmount
      );
      const shouldUseRemainingSplitAmount =
        checkoutSplitPaymentUseRemainingAmount === true ||
        String(checkoutSplitPaymentUseRemainingAmount).toLowerCase() === "true";
      const shouldUseResumeCodAmount =
        isResumeSplitCheckout && isCodModeSelected();

      if (shouldUseRemainingSplitAmount || shouldUseResumeCodAmount) {
        return resolvedSplitResumeAmount || enteredSplitAmount;
      }

      if (resolvedSplitResumeAmount) {
        return enteredSplitAmount;
      }

      return enteredSplitAmount;
    };

    const shouldSubmitSplitPayment =
      (shouldUseSplitPaymentForCheckout || shouldForceSplitCodPayment) &&
      !enableLinkPaymentOption;
    const hasActiveSplitOrder =
      shouldSubmitSplitPayment &&
      Boolean(splitPaymentOrderId || resolvedSplitPaymentOrderId);
    // Existing split/link orders have already passed cart validation at creation.
    if (!isResumeSplitCheckout && !hasActiveSplitOrder && !enableLinkPaymentOption) {
      const quantityError = await validateCheckoutQuantity(fpi, { buyNow, cartId: cart_id });
      if (quantityError) {
        showSnackbar(quantityError, "error");
        return;
      }
    }

    const getSplitSessionValue = (key) => {
      if (!isRunningOnClient()) {
        return "";
      }

      try {
        return sessionStorage.getItem(key) || "";
      } catch (error) {
        return "";
      }
    };
    const isSplitCodPayment = () =>
      isCodModeSelected() &&
      (shouldForceSplitCodPayment ||
        (isSplitCodAvailable &&
          isSplitCodPaymentActive &&
          hasActiveSplitOrder));
    const isResumeSplitCodPayment = () =>
      hasActiveSplitOrder &&
      (isSplitCodCheckoutFromParams ||
        (isResumeSplitCheckout && isCodModeSelected()));
    const isSuccessfulSplitPaymentResponse = (response) => {
      const responsePayload = response?.payload || response?.data || response;
      const createPaymentOrder = getSplitCreatePaymentOrder(response);

      return (
        responsePayload?.success === true ||
        createPaymentOrder?.success === true ||
        Boolean(getSplitCheckoutOrderId(response))
      );
    };
    const redirectToSplitOrderStatus = (response, options = {}) => {
      const {
        fallbackOrderId = "",
        includeResumeSplitCod = false,
        includeSplitCod = true,
      } = options;
      const orderId = getSplitCheckoutOrderId(response) || fallbackOrderId;

      if (!orderId) {
        return false;
      }

      const params = new URLSearchParams({
        order_id: orderId,
        splitPay: "true",
        success: "true",
      });
      const setOptionalParam = (key, value) => {
        if (value !== undefined && value !== null && String(value).trim()) {
          params.set(key, String(value));
        }
      };

      setOptionalParam("id", cart_id || cart?.id || bagData?.id);
      setOptionalParam("address_id", address_id);
      setOptionalParam("billing_address_id", billing_address_id || address_id);
      setOptionalParam(
        "split_order_id",
        orderId || resolvedSplitPaymentOrderId
      );
      setOptionalParam(
        "checkout_id",
        getSplitSessionValue("splitPaymentCheckoutId") ||
          cart_id ||
          cart?.id ||
          bagData?.id
      );
      setOptionalParam("split_cart_id", cart_id || cart?.id || bagData?.id);
      setOptionalParam(
        "total_splits",
        getSplitSessionValue("splitPaymentTotalSplits")
      );
      setOptionalParam(
        "remaining_amount",
        resolvedSplitResumeAmount ||
          getSplitSessionValue("splitPaymentRemainingAmount")
      );
      setOptionalParam(
        "total_amount",
        getSplitSessionValue("splitPaymentTotalAmount") || getTotalValue?.()
      );
      if (
        includeSplitCod &&
        (isSplitCodCheckoutFromParams ||
          (isSplitCodAvailable &&
            (isSplitCodPaymentActive || isSplitCodPayment())))
      ) {
        setOptionalParam("split_cod", "true");
      }
      if (includeResumeSplitCod) {
        setOptionalParam("resume_split_cod", "true");
      }

      navigate(`/cart/order-status?${params.toString()}`, { replace: true });
      return true;
    };

    const getSplitFailureCallbackUrl = ({ includeSplitCod = false } = {}) => {
      const params = new URLSearchParams({
        id: cart_id || cart?.id || bagData?.id || "",
        address_id,
        failed: "true",
      });

      if (includeSplitCod) {
        params.set("splitPay", "true");
        params.set("split_cod", "true");
      } else if (isResumeSplitCheckout) {
        params.set("resumeSplit", "true");
      }

      return `${window.location.origin}/cart/checkout?${params.toString()}`;
    };

    const submitPayment = async (payload) => {
      if (!shouldSubmitSplitPayment) {
        return fpi.payment.checkoutPayment(payload);
      }

      if (!fpi?.payment?.paySplit) {
        showSnackbar(t("resource.common.error_message"), "error");
        return Promise.resolve(null);
      }

      const amount = getSplitPayAmount();
      // if (!amount) {
      //   showSnackbar(t("resource.common.error_message"), "error");
      //   return Promise.resolve(null);
      // }

      const splitOrderConfig = {
        ...splitPaymentConfigForOrder,
        isSplitCodOrder:
          shouldForceSplitCodPayment ||
          splitPaymentConfigForOrder.isSplitCodOrder,
      };
      let activeSplitOrderId =
        splitPaymentOrderId || resolvedSplitPaymentOrderId;

      if (!activeSplitOrderId && !isResumeSplitCheckout) {
        const splitPaymentOrder = await createSplitOrder({
          amount,
          splitPaymentConfig: splitOrderConfig,
        });

        activeSplitOrderId = splitPaymentOrder?.orderId || "";
      }

      if (!activeSplitOrderId) {
        showSnackbar(t("resource.common.error_message"), "error");
        setIsPaymentLoading(false);
        return Promise.resolve(null);
      }

      const paySplitWithOrder = async (orderId) => {
        const splitPaymentPayload = {
          order_id: orderId,
          amount,
          payment_mode: payload.payment_mode,
          aggregator_name: payload.aggregator_name,
          payment_identifier:
            payload.payment_mode === "CARD"
              ? payload.payment_identifier || payload.payment?.card_id || ""
              : payload.payment_identifier ||
                payload.payment?.code ||
                payload.payment?.payment_mode_id ||
                payload.payment?.name ||
                "",
          merchant_code:
            payload.merchant_code ||
            payload.payment?.merchant_code ||
            payload.payment?.code ||
            "",
          payment: payload.payment || {},
          paymentflow: payload.paymentflow || {},
          // For cards, payment.name is the cardholder, not the payment method.
          name:
            payload.payment_mode === "CARD"
              ? "CARD"
              : payload.name || payload.payment?.name || payload.payment_mode,
          shipment_id: payload.shipment_id,
          upi_app: payload.upi_app || "",
          failure_callback_url: getSplitFailureCallbackUrl({
            includeSplitCod:
              isSplitCodCheckoutFromParams ||
              (!isResumeSplitCheckout &&
                isCodModeSelected() &&
                (shouldForceSplitCodPayment || isSplitCodPaymentActive)),
          }),
        };

        try {
          return await fpi.payment.paySplit(splitPaymentPayload);
        } catch (error) {
          if (isSplitPaymentOrderExpiredResponse(error)) {
            return error;
          }

          throw error;
        }
      };

      const response = await paySplitWithOrder(activeSplitOrderId);

      if (!isSplitPaymentOrderExpiredResponse(response)) {
        return response;
      }

      const canCreateFreshSplitOrder =
        !isResumeSplitCheckout && !splitOrderIdFromParams;

      persistSplitPaymentOrderId("");

      if (!canCreateFreshSplitOrder) {
        const splitPaymentErrorMessage = getSplitPaymentErrorMessage(response);

        if (isResumeSplitCheckout && splitPaymentErrorMessage) {
          setErrorMessage(splitPaymentErrorMessage);
        }

        setIsPaymentLoading(false);
        return response;
      }

      const splitPaymentOrder = await createSplitOrder({
        amount,
        splitPaymentConfig: splitOrderConfig,
      });
      const freshOrderId = splitPaymentOrder?.orderId || "";

      if (!freshOrderId) {
        setIsPaymentLoading(false);
        return null;
      }

      const retryResponse = await paySplitWithOrder(freshOrderId);

      if (isSplitPaymentOrderExpiredResponse(retryResponse)) {
        setIsPaymentLoading(false);
        return null;
      }

      return retryResponse;
    };

    const withStoreCredit = (currentModeOfPayment, extra = {}) =>
      isStoreCreditApplied
        ? {
            payment_methods: [currentModeOfPayment, storeCreditPayment],
            ...extra,
          }
        : {};

    const handleLinkOrStandardCheckout = async (
      selected,
      modeOverride,
      linkDataFn,
      standardFn
    ) => {
      if (enableLinkPaymentOption) {
        const linkOrderInfo = await createLinkOrder(selected, modeOverride);
        return submitPayment({
          ...baseLinkCheckoutPayload(selected, modeOverride),
          success: linkOrderInfo?.success,
          ...linkDataFn(linkOrderInfo),
        });
      }
      return standardFn();
    };

    const handleCheckoutError = (res, fallback) => {
      const splitPaymentErrorMessage = getSplitPaymentErrorMessage(res);

      if (isResumeSplitCheckout && splitPaymentErrorMessage) {
        setErrorMessage(splitPaymentErrorMessage);
      }

      if (isSplitPaymentOrderExpiredResponse(res)) {
        return fallback?.(res);
      }

      if (splitPaymentErrorMessage) {
        setErrorMessage(splitPaymentErrorMessage);
      }
      return fallback?.(res);
    };

    // --- Mode handlers ---

    const handlers = {
      CREDITNOTE: async () => {
        setIsPaymentLoading(true);
        const { merchant_code, code, aggregator_name } =
          partialPaymentOption?.list[0] || {};

        addParamsToLocation({
          ...getQueryParams(),
          aggregator_name,
          payment_mode: code ?? "",
          payment_identifier: code ?? "",
          merchant_code,
        });

        if (storeCreditApplied?.isFullyApplied) {
          // When cart total is 0 (fully covered by credit note), we need to pass payment_methods
          // with proper structure including payment_gateway
          const creditNotePayment = {
            mode: code ?? "",
            name: code ?? "",
            payment: "required",
            payment_meta: {
              merchant_code,
              payment_gateway: aggregator_name || "Fynd",
              payment_identifier: code ?? "",
            },
          };

          await submitPayment({
            payment: partialPaymentOption?.list[0],
            id: cart_id,
            buy_now: buyNow,
            address_id,
            billing_address_id: billing_address_id || address_id,
            ...getStaffPayload(),
            payment_mode: code ?? "",
            aggregator_name,
            payment_identifier: code ?? "",
            merchant_code,
            payment_methods: [creditNotePayment],
          });
        }
      },

      newCARD: async () => {
        try {
          setIsPaymentLoading(true);
          addParamsToLocation({
            ...getQueryParams(),
            aggregator_name: selectedNewCardData.aggregator_name,
            payment_mode: "CARD",
          });

          if (enableLinkPaymentOption) {
            const linkOrderInfo = await createLinkOrder(
              selectedNewCardData,
              "CARD"
            );
            const cardRes = await submitPayment({
              ...baseLinkCheckoutPayload(selectedNewCardData, "CARD"),
              success: linkOrderInfo?.success,
              data: {
                amount: linkOrderInfo?.data?.amount,
                callback_url: linkOrderInfo?.data?.callback_url,
                contact: linkOrderInfo?.data?.contact,
                currency: linkOrderInfo?.data?.currency,
                customer_id: linkOrderInfo?.data?.customer_id,
                email: linkOrderInfo?.data?.email,
                method: linkOrderInfo?.data?.method,
                order_id: linkOrderInfo?.data?.order_id,
                "card[name]": selectedCardData?.name,
                "card[number]": selectedCardData?.card_number,
                "card[cvv]": selectedCardData?.cvv,
                "card[expiry_month]": selectedCardData?.exp_month,
                "card[expiry_year]": selectedCardData?.exp_year,
              },
              payment: {
                ...selectedNewCardData,
                ...selectedCardData,
                is_card_secure: isCardSecure,
              },
            });
            if (cardRes?.meta?.requestStatus === "rejected") {
              setIsPaymentLoading(false);
              return cardRes?.payload;
            }
          } else {
            const payload = { payment_mode: "CARD", id: cart_id, address_id };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedNewCardData
            );
            const res = await submitPayment({
              ...options,
              aggregator_name: selectedNewCardData.aggregator_name,
              payment: {
                ...selectedNewCardData,
                ...selectedCardData,
                is_card_secure: isCardSecure,
              },
              address_id,
              billing_address_id: address_id,
              paymentflow: getPaymentflow(selectedNewCardData.aggregator_name),
              buy_now: buyNow,
              ...getStaffPayload(),
              ...(isStoreCreditApplied && {
                payment_methods: [currentModeOfPayment, storeCreditPayment],
              }),
            });
            if (res?.meta?.requestStatus === "rejected") {
              setIsPaymentLoading(false);
              return res?.payload;
            }
            return res?.payload?.data?.checkoutCart;
          }
        } catch (error) {
          console.log(error);
        } finally {
          setIsPaymentLoading(false);
        }
      },

      CARD: async () => {
        try {
          setIsPaymentLoading(true);
          addParamsToLocation({
            ...getQueryParams(),
            aggregator_name: selectedCard.aggregator_name,
            payment_mode: mode,
            payment_identifier: selectedCard.card_id,
            card_reference: selectedCard.card_reference,
          });
          const payload = { payment_mode: "CARD", id: cart_id, address_id };
          const { id, is_redirection, ...options } = payload;

          // Build current mode of payment with proper structure
          const currentModeOfPayment = getCurrentModeOfPayment(
            { payment_mode: "CARD", id: cart_id, address_id },
            selectedCard
          );

          const res = await submitPayment({
            ...options,
            aggregator_name: selectedCard.aggregator_name,
            payment_identifier: selectedCard.card_id,
            payment: {
              ...selectedCard,
              card_security_code: selectedCardCvv,
              is_card_secure:
                selectedCard.compliant_with_tokenisation_guidelines,
            },
            address_id,
            billing_address_id: address_id,
            paymentflow: getPaymentflow(selectedCard.aggregator_name),
            buy_now: buyNow,
            ...getStaffPayload(),
            ...(isStoreCreditApplied && {
              payment_methods: [currentModeOfPayment, storeCreditPayment],
              store_credit,
              partialPaymentOption,
            }),
          });
          if (res?.meta?.requestStatus === "rejected") {
            setIsPaymentLoading(false);
            return res?.payload;
          }
        } catch (error) {
          console.log(error);
        } finally {
          setIsPaymentLoading(false);
        }
      },

      WL: async () => {
        setIsPaymentLoading(true);
        addParamsToLocation({
          ...getQueryParams(),
          aggregator_name: selectedWallet.aggregator_name,
          payment_mode: mode,
          payment_identifier: selectedWallet.code ?? "",
          merchant_code: selectedWallet.merchant_code,
        });

        const linkDataFn = (linkOrderInfo) => ({
          data: {
            ...pickLinkOrderData(linkOrderInfo),
            wallet: selectedWallet.code ?? "",
          },
          success: linkOrderInfo?.success,
        });

        const res = await handleLinkOrStandardCheckout(
          selectedWallet,
          mode,
          linkDataFn,
          async () => {
            const payload = { payment_mode: "WL", id: cart_id, address_id };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedWallet
            );
            return submitPayment({
              ...baseCheckoutPayload(selectedWallet),
              ...options,
              ...withStoreCredit(currentModeOfPayment),
            });
          }
        );
        setIsPaymentLoading(false);
        handleCheckoutError(res);
      },

      UPI: async () => {
        setIsPaymentLoading(true);
        try {
          if (selectedUpiIntentApp && selectedUpiIntentApp !== "any") {
            setShowUpiRedirectionModal(true);
          }

          if (vpa) {
            const res = await fpi.executeGQL(VALID_UPI, {
              validateVPARequestInput: {
                upi_vpa: vpa,
                aggregator: selectedUPIData.aggregator_name,
              },
            });
            if (!res?.data?.validateVPA?.data?.is_valid) {
              setUPIError(true);
              return { isUPIError: true };
            }
          }

          addParamsToLocation({
            ...getQueryParams(),
            aggregator_name: selectedUPIData.aggregator_name,
            payment_mode: mode,
            payment_identifier: vpa,
            merchant_code: selectedUPIData.merchant_code,
          });

          const upiExtras = {
            upi_app: selectedUpiIntentApp,
            payment_identifier: vpa,
            payment_extra_identifiers: { consent: upiSaveForLaterChecked },
            payment: { ...selectedUPIData, upi: vpa },
            address_id,
            billing_address_id: address_id,
            aggregator_name: selectedUPIData.aggregator_name,
            paymentflow: getPaymentflow(selectedUPIData.aggregator_name),
            buy_now: buyNow,
            ...getStaffPayload(),
          };

          let finalres;
          if (enableLinkPaymentOption) {
            const linkOrderInfo = await createLinkOrder(selectedUPIData);
            if (typeof onUpiOrderCreated === "function") {
              const linkOrderId =
                linkOrderInfo?.data?.merchant_order_id ||
                paymentLinkData?.external_order_id ||
                "";
              if (
                linkOrderInfo &&
                linkOrderInfo.success !== false &&
                linkOrderId
              ) {
                onUpiOrderCreated(linkOrderId);
              }
            }
            finalres = await submitPayment({
              ...baseLinkCheckoutPayload(selectedUPIData),
              ...upiExtras,
              success: linkOrderInfo?.success,
              data: { ...pickLinkOrderData(linkOrderInfo), vpa },
            });
          } else {
            const payload = {
              aggregator_name: selectedUPIData.aggregator_name,
              payment_mode: mode,
              payment_identifier: selectedUPIData.code ?? "",
              merchant_code: selectedUPIData.merchant_code,
              id: cart_id,
            };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedUPIData,
              vpa
            );
            finalres = await submitPayment({
              ...options,
              ...upiExtras,
              payment_methods: isStoreCreditApplied
                ? [currentModeOfPayment, storeCreditPayment]
                : [],
            });
          }

          if (finalres?.meta?.requestStatus === "rejected") {
            setShowUpiRedirectionModal(false);
            return finalres?.payload;
          }
          return {
            ...finalres,
            aggregator_name: selectedUPIData.aggregator_name,
          };
        } catch (error) {
          console.error("Error during UPI payment process:", error);
        } finally {
          setIsPaymentLoading(false);
        }
      },

      QR: async () => {
        setIsQrCodeLoading(true);
        try {
          addParamsToLocation({
            ...getQueryParams(),
            aggregator_name: selectedQrData.aggregator_name,
            payment_mode: mode,
            payment_identifier: selectedQrData.code ?? "",
            merchant_code: selectedQrData.merchant_code,
          });

          let res;
          if (enableLinkPaymentOption) {
            const linkOrderInfo = await createLinkOrder(selectedQrData);
            res = await submitPayment({
              ...baseLinkCheckoutPayload(selectedQrData),
              payment: { ...selectedQrData },
              data: linkOrderInfo?.data,
              success: linkOrderInfo?.success,
            });
          } else {
            const payload = { payment_mode: "QR", id: cart_id, address_id };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedQrData
            );
            res = await submitPayment({
              ...baseCheckoutPayload(selectedQrData),
              ...options,
              payment_mode: mode,
              ...withStoreCredit(currentModeOfPayment),
            });
          }

          if (res?.meta?.requestStatus === "rejected") return res?.payload;
          return res;
        } catch (err) {
          setIsQrCodeLoading(false);
        }
      },

      NB: async () => {
        setIsPaymentLoading(true);
        addParamsToLocation({
          ...getQueryParams(),
          aggregator_name: selectedNB.aggregator_name,
          payment_mode: mode,
          payment_identifier: selectedNB.code ?? "",
          merchant_code: selectedNB.merchant_code,
        });

        const res = await handleLinkOrStandardCheckout(
          selectedNB,
          mode,
          (linkOrderInfo) => ({
            data: {
              ...pickLinkOrderData(linkOrderInfo),
              bank: selectedNB.code ?? "",
            },
            success: linkOrderInfo?.success,
          }),
          async () => {
            const payload = { payment_mode: "NB", id: cart_id, address_id };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedNB
            );
            return submitPayment({
              ...baseCheckoutPayload(selectedNB),
              ...options,
              queryParams: getQueryParams(),
              ...withStoreCredit(currentModeOfPayment),
            });
          }
        );
        setIsPaymentLoading(false);
        handleCheckoutError(res);
      },

      COD: async () => {
        setErrorMessage("");
        return handlers.PP();
      },
      PP: async () => {
        let validateCouponCode = true;
        setIsPaymentLoading(true);
        if (bagData?.breakup_values?.coupon?.uid) {
          const isvalid = await validateCoupon(validateCouponPayload);
          validateCouponCode =
            isvalid?.data?.validateCoupon?.coupon_validity?.valid;
        }
        if (validateCouponCode) {
          const payload = { payment_mode: mode, id: cart_id, address_id };
          addParamsToLocation({
            ...getQueryParams(),
            aggregator_name: selectedTabData?.aggregator_name,
            payment_mode: mode,
            payment_identifier: `${selectedTabData?.payment_mode_id}`,
          });
          const { id, is_redirection, ...options } = payload;

          // Check if total is zero (zero-pay scenario)
          const isZeroPay = getTotalValue() === 0;

          // Build payment_methods for zero-pay or partial payment scenarios
          let paymentMethodsConfig = {};
          if (isStoreCreditApplied || isZeroPay) {
            // For zero-pay, ensure we have proper aggregator_name
            const aggregator =
              selectedTabData?.aggregator_name ||
              selectedTabData?.list?.[0]?.aggregator_name ||
              "Fynd";

            // Get current mode of payment with proper payment_meta structure including payment_gateway
            const currentModeOfPayment = {
              mode,
              name: mode,
              payment: "required",
              payment_meta: {
                merchant_code: selectedTabData?.merchant_code || "",
                payment_gateway: aggregator,
                payment_identifier:
                  selectedTabData?.code ||
                  selectedTabData?.payment_mode_id ||
                  "",
              },
            };

            // When cart total is 0 (fully covered), only include the payment method
            if (isZeroPay) {
              paymentMethodsConfig = {
                payment_methods: [currentModeOfPayment],
              };
            } else {
              // Partial payment scenario - include both payment method and store credit
              paymentMethodsConfig = {
                payment_methods: [currentModeOfPayment, storeCreditPayment],
                store_credit,
                partialPaymentOption,
              };
            }
          }

          const basePayload = {
            ...options,
            aggregator_name:
              selectedTabData?.aggregator_name ||
              selectedTabData?.list?.[0]?.aggregator_name ||
              "Fynd",
            queryParams: getQueryParams(),
            payment: selectedTabData,
            address_id,
            billing_address_id: address_id,
            paymentflow: getPaymentflow(selectedTabData?.aggregator_name),
            buy_now: buyNow,
            ...getStaffPayload(),
          };

          const res = await submitPayment({
            ...basePayload,
            ...paymentMethodsConfig,
          });
          if (
            (isSplitCodPayment() || isResumeSplitCodPayment()) &&
            isSuccessfulSplitPaymentResponse(res) &&
            redirectToSplitOrderStatus(res, {
              fallbackOrderId: resolvedSplitPaymentOrderId,
              includeResumeSplitCod: false,
              includeSplitCod: isSplitCodPayment() || isResumeSplitCodPayment(),
            })
          ) {
            return;
          }

          setIsPaymentLoading(false);
          handleCheckoutError(res);
        } else {
          setIsPaymentLoading(false);
        }
      },

      PL: async () => {
        setIsPaymentLoading(true);
        addParamsToLocation({
          ...getQueryParams(),
          aggregator_name: selectedPayLater.aggregator_name,
          payment_mode: mode,
          payment_identifier: selectedPayLater.code ?? "",
          merchant_code: selectedPayLater.merchant_code,
        });

        const res = await handleLinkOrStandardCheckout(
          selectedPayLater,
          mode,
          (linkOrderInfo) => ({
            data: {
              ...pickLinkOrderData(linkOrderInfo),
              provider: selectedPayLater.code ?? "",
            },
            success: linkOrderInfo?.success,
          }),
          async () => {
            const payload = { payment_mode: "PL", id: cart_id, address_id };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedPayLater
            );
            return submitPayment({
              ...baseCheckoutPayload(selectedPayLater),
              ...options,
              queryParams: getQueryParams(),
              ...withStoreCredit(currentModeOfPayment),
            });
          }
        );
        setIsPaymentLoading(false);
        handleCheckoutError(res);
      },

      CARDLESS_EMI: async () => {
        setIsPaymentLoading(true);
        addParamsToLocation({
          ...getQueryParams(),
          aggregator_name: selectedCardless.aggregator_name,
          payment_mode: mode,
          payment_identifier: selectedCardless.code ?? "",
          merchant_code: selectedCardless.merchant_code,
        });

        const res = await handleLinkOrStandardCheckout(
          selectedCardless,
          mode,
          (linkOrderInfo) => ({ data: linkOrderInfo?.data }),
          async () => {
            const payload = {
              payment_mode: "CARDLESS_EMI",
              id: cart_id,
              address_id,
            };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedCardless
            );
            return submitPayment({
              ...baseCheckoutPayload(selectedCardless),
              ...options,
              queryParams: getQueryParams(),
              ...withStoreCredit(currentModeOfPayment),
            });
          }
        );
        setIsPaymentLoading(false);
        handleCheckoutError(res);
      },

      Other: async () => {
        setIsPaymentLoading(true);
        addParamsToLocation({
          ...getQueryParams(),
          aggregator_name: selectedOtherPayment.aggregator_name,
          payment_mode: selectedOtherPayment.code ?? "",
          payment_identifier: selectedOtherPayment.code ?? "",
          merchant_code: selectedOtherPayment.merchant_code,
        });

        const res = await handleLinkOrStandardCheckout(
          { ...selectedOtherPayment, name: selectedOtherPayment.code ?? "" },
          selectedOtherPayment.code ?? "",
          (linkOrderInfo) => ({
            payment: selectedOtherPayment,
            data: {
              ...pickLinkOrderData(linkOrderInfo),
              merchant_order_id: linkOrderInfo?.data?.merchant_order_id || "",
              merchant_transaction_id:
                linkOrderInfo?.data?.merchant_transaction_id || "",
              upi_app: "",
              access_code: linkOrderInfo?.data?.access_code || "",
              base64_html: linkOrderInfo?.data?.base64_html || "",
              enc_message: linkOrderInfo?.data?.enc_message || "",
              merchant_id: linkOrderInfo?.data?.merchant_id || "",
              transaction_token: linkOrderInfo?.data?.transaction_token || "",
            },
            success: linkOrderInfo?.success,
          }),
          async () => {
            const payload = {
              aggregator_name: selectedOtherPayment.aggregator_name,
              payment_mode: selectedOtherPayment.code ?? "",
              payment_identifier: selectedOtherPayment.code ?? "",
              merchant_code: selectedOtherPayment.merchant_code,
              id: cart_id,
            };
            const { id, is_redirection, ...options } = payload;
            const currentModeOfPayment = getCurrentModeOfPayment(
              payload,
              selectedOtherPayment
            );
            return submitPayment({
              ...options,
              merchant_code: selectedOtherPayment.code ?? "",
              payment: selectedOtherPayment,
              address_id,
              billing_address_id: address_id,
              paymentflow: getPaymentflow(selectedOtherPayment.aggregator_name),
              buy_now: buyNow,
              ...getStaffPayload(),
              ...withStoreCredit(currentModeOfPayment),
            });
          }
        );
        handleCheckoutError(res, () => setIsPaymentLoading(false));
      },
    };

    const handler = handlers[mode];
    if (handler) return handler();
  };

  // Helper to extract common link order response fields
  const pickLinkOrderData = (linkOrderInfo) => ({
    amount: linkOrderInfo?.data?.amount,
    callback_url: linkOrderInfo?.data?.callback_url,
    contact: linkOrderInfo?.data?.contact,
    currency: linkOrderInfo?.data?.currency,
    customer_id: linkOrderInfo?.data?.customer_id,
    email: linkOrderInfo?.data?.email,
    method: linkOrderInfo?.data?.method,
    order_id: linkOrderInfo?.data?.order_id,
  });

  const checkAndUpdatePaymentStatus = async (payload) => {
    return fpi.executeGQL(CHECK_AND_UPDATE_PAYMENT_STATUS, {
      paymentStatusUpdateRequestInput: payload,
    });
  };

  const cancelPayment = async (payload) => {
    setIsLoading(false);
    return fpi.executeGQL(RESEND_OR_CANCEL_PAYMENT, {
      resendOrCancelPaymentRequestInput: payload,
    });
  };

  const PaymentOptionsList = () => {
    const tempOpt = [];
    const isSplitResumePayment =
      isSplitPayEnabled && Boolean(resolvedSplitPaymentOrderId);
    let orderedOptions = enableLinkPaymentOption
      ? linkPaymentOptions
      : orderBy(paymentOption?.payment_option, "display_priority", "asc");

    orderedOptions = orderedOptions.filter((opt) =>
      isSplitPayEnabled && !enableLinkPaymentOption
        ? opt.name !== "SPLIT" && opt.flow !== "standard"
        : opt.flow === "custom"
    );
    orderedOptions = orderedOptions.filter(
      (opt) => !opt.list?.[0]?.partial_payment_allowed
    );
    if (!isSplitResumePayment) {
      orderedOptions = orderedOptions.filter((opt) => opt.name !== "SPLIT");
    }
    if (shouldHideCodOption) {
      orderedOptions = orderedOptions.filter((opt) => opt.name !== "COD");
    }
    // orderedOptions = orderedOptions.filter((opt) => opt.name !== "QR");
    orderedOptions?.forEach((optn) => {
      const data = PAYMENT_OPTIONS_SVG[optn.name];
      const subMopIcons = [];
      if (optn?.name === "CARD") {
        optn?.supported_methods?.slice(0, 3)?.forEach((opt) => {
          subMopIcons.push(opt?.logo);
        });
      }

      optn?.list?.slice(0, 3)?.forEach((opt) => {
        if (opt.name !== "UPI") {
          subMopIcons.push(opt?.logo_url?.small);
        }
      });
      const paymentIcon = PAYMENT_OPTIONS_ICON[optn.name];
      tempOpt.push({
        display_name: optn.display_name,
        svg: data ?? "payment-other",
        image_src: paymentIcon ?? null,
        subMopIcons,
        name: optn.name,
      });
    });

    return tempOpt;
  };

  const fetchCreditNoteBalance = async (
    aggregator = "creditnote",
    transactionAmount = null
  ) => {
    try {
      // Get transaction_amount from parameter, bagData, or default to 0
      let transaction_amount = transactionAmount;

      if (transaction_amount === null || transaction_amount === undefined) {
        transaction_amount =
          bagData?.breakup_values?.display?.[
            bagData?.breakup_values?.display?.length - 1
          ]?.value;
      }

      // Ensure transaction_amount is a valid number (default to 0 if still undefined)
      if (
        transaction_amount === null ||
        transaction_amount === undefined ||
        Number.isNaN(transaction_amount)
      ) {
        transaction_amount = 0;
      }

      const payload = {
        customerAndCreditSummary: {
          user_id,
          cart_id,
          transaction_amount,
          aggregator,
        },
      };
      const { data, errors } = await fpi.executeGQL(
        CREDIT_NOTE_BALANCE,
        payload
      );

      if (errors) {
        throw errors;
      }
      setIsCreditNoteApplied(
        data?.validateCustomerAndCreditSummary?.is_applied
      );
      fpi.custom.setValue(
        "creditNoteApplied",
        data?.validateCustomerAndCreditSummary?.is_applied
      );
      return data?.validateCustomerAndCreditSummary;
    } catch (error) {
      console.error(error);
    }
  };

  function otherOptions() {
    const otherPaymentOptions =
      linkPaymentOptions?.length > 0
        ? linkPaymentOptions
        : paymentOption?.payment_option;
    let optn = otherPaymentOptions?.filter((opt) => {
      return (
        opt.name !== "CARD" &&
        opt.name !== "WL" &&
        opt.name !== "UPI" &&
        opt.name !== "NB" &&
        opt.name !== "CARDLESS_EMI" &&
        opt.name !== "PL" &&
        opt.name !== "COD" &&
        opt.name !== "SPLIT"
      );
    });
    optn = optn?.filter?.((opt) => !opt.list?.[0]?.partial_payment_allowed);
    optn = optn?.filter?.((opt) => opt.flow === "standard");
    return optn?.length > 0 ? optn : [];
  }

  const updatePartialPayment = async () => {
    try {
      setIsLoading(true);
      let option = paymentOption?.payment_option?.find(
        ({ name }) => name === "CREDITNOTE"
      );

      option = { ...option };

      const list = [];

      if (option?.list?.length > 0) {
        for (let i = 0; i < option?.list?.length; i++) {
          const { partial_payment_allowed, aggregator_name } = option?.list[i];
          if (partial_payment_allowed && !option.list[i].balance) {
            // eslint-disable-next-line no-await-in-loop
            const data = await fetchCreditNoteBalance(aggregator_name);
            list.push({ ...option.list[i], balance: data });
            option.list = list;
          }
        }
        setPartialPaymentOption(option);
      }
    } catch (error) {
      console.log(error);
    } finally {
      setIsLoading(false);
    }
  };

  const shouldSkipNextCodReset = () => {
    if (!skipNextCodResetRef.current) {
      return false;
    }

    skipNextCodResetRef.current = false;
    return true;
  };

  const refreshPaymentOptionsFromCart = async (cartData, forceRefresh = false) => {
    if (!cartData) {
      if (forceRefresh) throw new Error("Cart not available");
      return;
    }

    const amount =
      cartData?.breakup_values?.display?.find((item) => item.key === "total")
        ?.value * 100 || 0;

    const resolvedCartId = cart_id || cartData?.id;
    if (!resolvedCartId) {
      if (forceRefresh) throw new Error("Cart ID not available");
      console.error("Cart ID not available for payment options");
      return;
    }

    const paymentPayload = {
      pincode: localStorage?.getItem("pincode") || "",
      cartId: resolvedCartId,
      checkoutMode: "self",
      amount,
      ...(shouldUseSplitPaymentForCheckout ? { displaySplit: true } : {}),
      ...(shouldUseSplitPaymentForCheckout && resolvedSplitPaymentOrderId
        ? { orderId: resolvedSplitPaymentOrderId }
        : {}),
    };
    if (!forceRefresh && shouldSkipDuplicatePaymentModeRoutesRequest(paymentPayload)) {
      return;
    }

    const response = await fpi.executeGQL(PAYMENT_OPTIONS, paymentPayload);
    if (forceRefresh && (response?.errors?.length ||
      !Array.isArray(response?.data?.paymentModeRoutes?.payment_options?.payment_option))) {
      throw new Error("Unable to refresh payment options");
    }
  };

  const updateStoreCredits = async (store_credit = false) => {
    const shouldResetSelectedPaymentMode = selectedTab === "COD";
    setIsLoading(true);
    setIsCreditNoteApplied(store_credit);
    if (!shouldResetSelectedPaymentMode) {
      setSelectedTab("");
    }
    fpi.custom.setValue("creditNoteApplied", store_credit);
    setPartialPaymentOption((prev) => ({
      ...prev,
      list: [
        {
          ...prev.list[0],
          balance: {
            ...prev.list[0].balance,
            is_applied: store_credit,
          },
        },
      ],
    }));
    const payload = {
      b: true,
      buyNow,
      id: cart_id,
      updateCartBreakupRequestInput: {
        store_credit,
      },
    };
    try {
      setCreditUpdating(true);
      const { data, errors } = await fpi.executeGQL(
        UPDATE_CART_BREAKUP,
        payload
      );

      if (errors) {
        throw errors;
      }

      if (shouldResetSelectedPaymentMode) {
        const selectionResult = await selectPaymentMode({
          id: cart_id,
          address_id,
          payment_mode: "",
          aggregator_name: "",
        });
        await refreshPaymentOptionsFromCart(
          selectionResult?.cartResponse?.data?.cart
        );
        skipNextCodResetRef.current = true;
        setSelectedTab("");
        return data;
      }

      await fetchCartDetails(fpi, { buyNow }).then(async ({ data, errors }) => {
        await refreshPaymentOptionsFromCart(data?.cart);
      });

      return data;
    } catch (error) {
      console.error(error);
    } finally {
      setCreditUpdating(false);
      setIsLoading(false);
    }
  };

  useEffect(() => {
    const hasCreditNotePaymentOption = paymentOption?.payment_option?.some(
      ({ name }) => name === "CREDITNOTE"
    );

    if (
      hasCreditNotePaymentOption &&
      currentStep === 2 &&
      !isSplitPayEnabled &&
      !partialPaymentOption?.list?.length
    ) {
      updatePartialPayment();
    }
  }, [
    paymentOption,
    currentStep,
    isSplitPayEnabled,
    partialPaymentOption?.list?.length,
  ]);

  return {
    selectedTab,
    getCurrencySymbol,
    selectedTabData,
    paymentConfig,
    paymentOption: enableLinkPaymentOption
      ? { payment_option: linkPaymentOptions }
      : paymentOption,
    isLoading,
    isQrCodeLoading,
    handleIsQrCodeLoading,
    showUpiRedirectionModal,
    loggedIn,
    proceedToPay,
    recoverUnavailableStoreCredit,
    createSplitOrder,
    getTotalValue,
    PaymentOptionsList,
    shouldHideCodOption,
    setSelectedTab,
    getUPIIntentApps,
    cardDetails,
    checkAndUpdatePaymentStatus,
    cancelPayment,
    isUPIError,
    setUPIError,
    Loader,
    otherOptions,
    validateCoupon,
    selectPaymentMode,
    validateCardDetails,
    partialPaymentOption,
    updateStoreCredits,
    shouldSkipNextCodReset,
    storeCreditApplied,
    setShowUpiRedirectionModal,
    errorMessage,
    setErrorMessage,
    setIsLoading,
    linkPaymentModeOptions,
    enableLinkPaymentOption,
    paymentLinkData,
    isApiLoading,
    showSnackbar,
    getLinkOrderDetails,
    creditUpdating,
    isPaymentLoading,
    fetchCreditNoteBalance,
    isCreditNoteApplied,
    setIsPaymentLoading,
    mopSelectionLoading,
  };
};

export default usePayment;
