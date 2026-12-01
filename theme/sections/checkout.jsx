import React, {
  useCallback,
  useEffect,
  useState,
  useMemo,
  useRef,
  useContext,
  createContext,
} from "react";
import { useSearchParams, useNavigate, useLocation } from "react-router-dom";
import { useGlobalStore, useGlobalTranslation, useFPI } from "fdk-core/utils";
import { BlockRenderer } from "fdk-core/components";

import SinglePageShipment from "@gofynd/theme-template/page-layouts/single-checkout/shipment/single-page-shipment";
import SingleAddress from "@gofynd/theme-template/page-layouts/single-checkout/address/single-address";
import CheckoutPayment from "@gofynd/theme-template/page-layouts/single-checkout/payment/checkout-payment";
import PriceBreakup from "@gofynd/theme-template/components/price-breakup/price-breakup";
import Stepper from "@gofynd/theme-template/components/stepper/stepper";
import Coupon from "@gofynd/theme-template/page-layouts/cart/Components/coupon/coupon";
import Comment from "@gofynd/theme-template/page-layouts/cart/Components/comment/comment";
import ZeroPayButton from "@gofynd/theme-template/page-layouts/single-checkout/payment/zero-pay-btn/zero-pay-btn";
import FyButton from "@gofynd/theme-template/components/core/fy-button/fy-button";
import "@gofynd/theme-template/pages/checkout/checkout.css";

import styles from "../styles/sections/checkout.less";
import {
  CHECKOUT_LANDING,
  PAYMENT_OPTIONS,
  FETCH_SHIPMENTS,
  ORDER_BY_ID,
} from "../queries/checkoutQuery";
import { CART_DETAILS, VALIDATE_COUPON } from "../queries/cartQuery";
import {
  useGoogleMapConfig,
  useDeliverPromise,
  useSnackbar,
} from "../helper/hooks";
import useAddress from "../page-layouts/single-checkout/address/useAddress";
import usePayment from "../page-layouts/single-checkout/payment/usePayment";
import useCart from "../page-layouts/cart/useCart";
import useCartCoupon from "../page-layouts/cart/useCartCoupon";
import useCartComment from "../page-layouts/cart/useCartComment";
import Loader from "../components/loader/loader";
import TrustBadges from "../components/trust-badges-block/trust-badges";
import SplitPaymentSummary from "../components/split-payment-summary/split-payment-summary";
import { shouldSkipDuplicatePaymentModeRoutesRequest } from "../helper/paymentModeRoutes";
import { isCheckoutAddressConfirmed } from "../helper/checkout-address-state";
import { startConfirmedCheckoutRequests } from "../helper/checkout-confirmation";
import {
  CheckoutAddressConfirmationContext,
  CheckoutConfirmationSection,
} from "../page-layouts/single-checkout/address/checkout-address-confirmation";
import {
  currencyFormat,
  formatLocale,
  isRunningOnClient,
  roundToDecimals,
  exceedsCartQuantity,
  CART_CHECKOUT_MESSAGE,
} from "../helper/utils";

const SPLIT_PAYMENT_MODE = "SPLIT";
const SPLIT_TOTAL_STORAGE_KEY = "splitPaymentTotalSplits";
const SPLIT_ORDER_STORAGE_KEY = "splitPaymentOrderId";
const SPLIT_CHECKOUT_STORAGE_KEY = "splitPaymentCheckoutId";
const SPLIT_CART_STORAGE_KEY = "splitPaymentCartId";
const SPLIT_ADDRESS_STORAGE_KEY = "splitPaymentAddressId";
const SPLIT_BILLING_ADDRESS_STORAGE_KEY = "splitPaymentBillingAddressId";
const SPLIT_TOTAL_AMOUNT_STORAGE_KEY = "splitPaymentTotalAmount";
const SPLIT_REMAINING_AMOUNT_STORAGE_KEY = "splitPaymentRemainingAmount";
const SPLIT_CART_ITEM_COUNT_STORAGE_KEY = "splitPaymentCartItemCount";
const SPLIT_COD_STORAGE_KEY = "splitPaymentCodEnabled";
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
const SPLIT_SESSION_STORAGE_KEYS = [
  SPLIT_TOTAL_STORAGE_KEY,
  SPLIT_ORDER_STORAGE_KEY,
  SPLIT_CHECKOUT_STORAGE_KEY,
  SPLIT_CART_STORAGE_KEY,
  SPLIT_ADDRESS_STORAGE_KEY,
  SPLIT_BILLING_ADDRESS_STORAGE_KEY,
  SPLIT_TOTAL_AMOUNT_STORAGE_KEY,
  SPLIT_REMAINING_AMOUNT_STORAGE_KEY,
  SPLIT_CART_ITEM_COUNT_STORAGE_KEY,
  SPLIT_COD_STORAGE_KEY,
];

function isSplitPaymentMode(paymentOption) {
  return (
    paymentOption?.name === SPLIT_PAYMENT_MODE ||
    paymentOption?.code === SPLIT_PAYMENT_MODE ||
    paymentOption?.merchant_code === SPLIT_PAYMENT_MODE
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

function getCodChargesFromPaymentOption(paymentOptionData) {
  const codOption = paymentOptionData?.payment_option?.find(
    (option) => option?.name === "COD"
  );
  const codCharge = [
    codOption?.list?.[0]?.cod_charges,
    codOption?.list?.[0]?.codCharges,
    codOption?.cod_charges,
    codOption?.codCharges,
  ].find((value) => value !== undefined && value !== null);

  return getSplitPaymentNumericAmount(codCharge);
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

function getFirstDefinedValue(...values) {
  return values.find((value) => value !== undefined && value !== null);
}

function getSplitNumber(value, fallback = 0) {
  const splitNumber = Number(value);

  return Number.isFinite(splitNumber)
    ? Math.max(Math.floor(splitNumber), 0)
    : fallback;
}

function hasSplitPaymentAmount(amount) {
  return String(amount ?? "").trim() !== "";
}

function getSplitPaymentNumericAmount(amount) {
  const numericAmount = Number(String(amount ?? "").replace(/[^\d.]/g, ""));

  return Number.isFinite(numericAmount) ? roundToDecimals(numericAmount, 2) : 0;
}

function getSplitMinimumTransactionAmount(splitPaymentConfig, baseAmount) {
  const minTransactionLimit =
    splitPaymentConfig?.minTransactionLimit ||
    splitPaymentConfig?.min_transaction_limit ||
    {};
  const minTransactionAmount = getSplitPaymentNumericAmount(
    splitPaymentConfig?.minTransactionAmount ?? minTransactionLimit?.value
  );
  const limitType = String(
    minTransactionLimit?.limit_type || minTransactionLimit?.limitType || ""
  )
    .trim()
    .toLowerCase();
  const minTransactionBaseAmount = getSplitPaymentNumericAmount(
    splitPaymentConfig?.minTransactionBaseAmount ??
      splitPaymentConfig?.min_transaction_base_amount ??
      baseAmount
  );

  if (!minTransactionAmount) {
    return 0;
  }

  if (limitType === "percentage") {
    return roundToDecimals(
      ((minTransactionBaseAmount || getSplitPaymentNumericAmount(baseAmount)) *
        minTransactionAmount) /
        100,
      2
    );
  }

  return minTransactionAmount;
}

function getPaymentOptionsErrorMessage(response) {
  const errors = [
    ...(Array.isArray(response?.errors) ? response.errors : []),
    ...(Array.isArray(response?.payload?.errors)
      ? response.payload.errors
      : []),
    ...(Array.isArray(response?.payload?.data?.errors)
      ? response.payload.data.errors
      : []),
    ...(Array.isArray(response?.data?.errors) ? response.data.errors : []),
    ...(Array.isArray(response?.data?.data?.errors)
      ? response.data.data.errors
      : []),
  ];
  const error = errors.find(
    (item) =>
      item?.message ||
      item?.details?.message ||
      item?.extensions?.details?.message
  );

  return (
    response?.message ||
    response?.payload?.message ||
    response?.payload?.data?.message ||
    response?.error?.message ||
    response?.details?.message ||
    error?.message ||
    error?.details?.message ||
    error?.extensions?.details?.message ||
    ""
  );
}

function isPaymentOptionsNullStoreError(message) {
  const normalizedMessage = String(message || "").toLowerCase();

  return (
    normalizedMessage.includes("cannot read properties of null") &&
    normalizedMessage.includes("payment_options")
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

function getSplitPaymentRoutesRequestKey(orderId, amount) {
  return `${orderId || ""}:${getSplitPaymentNumericAmount(amount)}`;
}

function isSplitPayValue(value) {
  return value === true || String(value).toLowerCase() === "true";
}

function setOptionalSessionValue(key, value) {
  if (value !== undefined && value !== null && String(value).trim() !== "") {
    sessionStorage.setItem(key, String(value));
  }
}

function isStoredSplitCheckoutCurrent(checkoutId) {
  const storedCheckoutId = getSessionValue(SPLIT_CHECKOUT_STORAGE_KEY);

  return Boolean(
    storedCheckoutId && checkoutId && storedCheckoutId === checkoutId
  );
}

function hasStoredSplitCheckoutMismatch(checkoutId) {
  const storedCheckoutId = getSessionValue(SPLIT_CHECKOUT_STORAGE_KEY);

  return Boolean(
    storedCheckoutId && checkoutId && storedCheckoutId !== checkoutId
  );
}

function hasStoredSplitCartContextMismatch(
  checkoutId,
  cartItemCount,
  totalAmount
) {
  if (!isStoredSplitCheckoutCurrent(checkoutId)) {
    return false;
  }

  const currentCartItemCount = getSplitPaymentNumericAmount(cartItemCount);
  const storedCartItemCount = getSplitPaymentNumericAmount(
    getSessionValue(SPLIT_CART_ITEM_COUNT_STORAGE_KEY)
  );
  const currentTotalAmount = getSplitPaymentNumericAmount(totalAmount);
  const storedTotalAmount = getSplitPaymentNumericAmount(
    getSessionValue(SPLIT_TOTAL_AMOUNT_STORAGE_KEY)
  );
  const isStoredSplitCod = isSplitPayValue(
    getSessionValue(SPLIT_COD_STORAGE_KEY)
  );
  const hasStoredSplitContext = Boolean(
    getSessionValue(SPLIT_ORDER_STORAGE_KEY) ||
    getSessionValue(SPLIT_TOTAL_AMOUNT_STORAGE_KEY) ||
    getSessionValue(SPLIT_REMAINING_AMOUNT_STORAGE_KEY)
  );

  if (!hasStoredSplitContext) {
    return false;
  }

  return Boolean(
    (currentCartItemCount &&
      (!storedCartItemCount || storedCartItemCount !== currentCartItemCount)) ||
    (!isStoredSplitCod &&
      currentTotalAmount &&
      storedTotalAmount &&
      storedTotalAmount !== currentTotalAmount)
  );
}

function clearSplitPaymentSessionStorage() {
  if (!isRunningOnClient()) {
    return;
  }

  try {
    SPLIT_SESSION_STORAGE_KEYS.forEach((key) => sessionStorage.removeItem(key));
  } catch (error) {
    // Ignore storage failures so checkout can continue normally.
  }
}

function getNumericSessionValue(key, checkoutId) {
  if (!isRunningOnClient()) {
    return 0;
  }

  try {
    if (!isStoredSplitCheckoutCurrent(checkoutId)) {
      return 0;
    }

    return getSplitPaymentNumericAmount(sessionStorage.getItem(key));
  } catch (error) {
    return 0;
  }
}

function getSessionValue(key) {
  if (!isRunningOnClient()) {
    return "";
  }

  try {
    return sessionStorage.getItem(key) || "";
  } catch (error) {
    return "";
  }
}

function getStoredSplitOrderId(checkoutId, cartItemCount, totalAmount) {
  const storedOrderId = getSessionValue(SPLIT_ORDER_STORAGE_KEY);

  if (
    !storedOrderId ||
    !isStoredSplitCheckoutCurrent(checkoutId) ||
    hasStoredSplitCartContextMismatch(checkoutId, cartItemCount, totalAmount)
  ) {
    return "";
  }

  return storedOrderId;
}

function setSplitPaySessionStorage(
  isSplitPaySelected,
  totalSplits = 0,
  splitCheckoutContext = {}
) {
  if (!isRunningOnClient()) {
    return;
  }

  try {
    if (isSplitPaySelected) {
      if (Number(totalSplits) > 0) {
        sessionStorage.setItem(SPLIT_TOTAL_STORAGE_KEY, String(totalSplits));
      }
      setOptionalSessionValue(
        SPLIT_ORDER_STORAGE_KEY,
        splitCheckoutContext.orderId
      );
      setOptionalSessionValue(
        SPLIT_CHECKOUT_STORAGE_KEY,
        splitCheckoutContext.checkoutId
      );
      setOptionalSessionValue(
        SPLIT_CART_STORAGE_KEY,
        splitCheckoutContext.cartId
      );
      setOptionalSessionValue(
        SPLIT_ADDRESS_STORAGE_KEY,
        splitCheckoutContext.addressId
      );
      setOptionalSessionValue(
        SPLIT_BILLING_ADDRESS_STORAGE_KEY,
        splitCheckoutContext.billingAddressId
      );
      setOptionalSessionValue(
        SPLIT_TOTAL_AMOUNT_STORAGE_KEY,
        splitCheckoutContext.totalAmount
      );
      setOptionalSessionValue(
        SPLIT_REMAINING_AMOUNT_STORAGE_KEY,
        splitCheckoutContext.remainingAmount
      );
      setOptionalSessionValue(
        SPLIT_CART_ITEM_COUNT_STORAGE_KEY,
        splitCheckoutContext.cartItemCount
      );
      if (splitCheckoutContext.isSplitCod) {
        sessionStorage.setItem(SPLIT_COD_STORAGE_KEY, "true");
      } else {
        sessionStorage.removeItem(SPLIT_COD_STORAGE_KEY);
      }
    }
  } catch (error) {
    // Ignore storage failures so checkout can continue normally.
  }
}

function getSplitPaymentTotalCount(
  splitPaymentOption,
  splitPaymentListItem,
  splitConfiguration = {}
) {
  const totalSplits = getFirstDefinedValue(
    splitPaymentOption?.total_splits,
    splitPaymentListItem?.total_splits,
    splitConfiguration?.total_splits,
    splitConfiguration?.totalSplits,
    splitPaymentOption?.split_count,
    splitPaymentOption?.available_splits,
    splitPaymentOption?.availableSplits,
    splitPaymentListItem?.split_count,
    splitPaymentListItem?.available_splits,
    splitPaymentListItem?.availableSplits,
    splitConfiguration?.split_count,
    splitConfiguration?.splitCount,
    splitConfiguration?.available_splits,
    splitConfiguration?.availableSplits,
    splitConfiguration?.max_transactions_allowed,
    splitConfiguration?.maxTransactionsAllowed,
    splitPaymentOption?.remaining_splits,
    splitPaymentListItem?.remaining_splits,
    splitConfiguration?.remaining_splits,
    splitConfiguration?.remainingSplits
  );

  return getSplitNumber(totalSplits);
}

function getSplitPaymentRemainingCount(
  splitPaymentOption,
  splitPaymentListItem,
  totalSplits,
  splitConfiguration = {}
) {
  const remainingSplits = getFirstDefinedValue(
    splitPaymentOption?.remaining_splits,
    splitPaymentListItem?.remaining_splits,
    splitConfiguration?.remaining_splits,
    splitConfiguration?.remainingSplits,
    totalSplits
  );

  return Math.min(getSplitNumber(remainingSplits, totalSplits), totalSplits);
}

function getSplitPaymentAvailabilityLabel(splitCount) {
  const count = Number(splitCount) || 0;
  const splitLabel = count === 1 ? "split" : "splits";

  return `${count} ${splitLabel} available`;
}

function getSplitPaymentSummaryPayments(totalSplits, remainingSplits) {
  const completedSplitCount = Math.max(totalSplits - remainingSplits, 0);

  return Array.from({ length: totalSplits }, (_, index) => {
    if (index < completedSplitCount) {
      return {
        status: "done",
        title: `Payment ${index + 1}`,
      };
    }

    if (remainingSplits > 0 && index === completedSplitCount) {
      return {
        status: "ongoing",
        title: `Payment ${index + 1}`,
      };
    }

    return {
      status: "pending",
      title: `Payment ${index + 1}`,
    };
  });
}

function isOngoingSplitPaymentStatus(status) {
  return ["active", "current", "in_progress", "ongoing"].includes(
    String(status || "").toLowerCase()
  );
}

function mapOngoingSplitPaymentAmount(payments, amount) {
  return (payments || []).map((payment) => {
    if (!isOngoingSplitPaymentStatus(payment?.status)) {
      return payment;
    }

    return {
      ...payment,
      amount,
    };
  });
}

function getSplitCodSummaryPayments({ amount, totalAmount }) {
  const splitAmount = getSplitPaymentNumericAmount(amount);
  const orderAmount = getSplitPaymentNumericAmount(totalAmount);
  const deliveryAmount =
    splitAmount > 0 && orderAmount > 0
      ? roundToDecimals(Math.max(orderAmount - splitAmount, 0), 2)
      : "";

  return [
    {
      amount: splitAmount || "",
      status: "ongoing",
      title: "Payment 1",
    },
    {
      amount: deliveryAmount,
      status: "pending",
      title: "Payment 2",
    },
  ];
}

function getSplitPaymentConfigFromOption(
  splitPaymentOption,
  amountPrefix,
  paymentOptionData
) {
  const splitPaymentListItem = getSplitPaymentListItem(splitPaymentOption);
  const splitConfiguration =
    paymentOptionData?.payment_flows?.fynd?.split_configuration ||
    paymentOptionData?.paymentFlows?.fynd?.splitConfiguration ||
    splitPaymentOption?.payment_flows?.fynd?.split_configuration ||
    splitPaymentOption?.paymentFlows?.fynd?.splitConfiguration ||
    splitPaymentListItem?.payment_flows?.fynd?.split_configuration ||
    splitPaymentListItem?.paymentFlows?.fynd?.splitConfiguration ||
    splitPaymentListItem?.split_configuration ||
    splitPaymentListItem?.splitConfiguration ||
    {};
  const minTransactionLimit =
    splitConfiguration?.min_transaction_limit ||
    splitConfiguration?.minTransactionLimit ||
    {};
  const totalSplits = getSplitPaymentTotalCount(
    splitPaymentOption,
    splitPaymentListItem,
    splitConfiguration
  );
  const remainingSplits = getSplitPaymentRemainingCount(
    splitPaymentOption,
    splitPaymentListItem,
    totalSplits,
    splitConfiguration
  );
  const completedSplitCount = Math.max(totalSplits - remainingSplits, 0);
  const completedPaymentMethod = getFirstDefinedValue(
    splitPaymentListItem?.completed_payment_method,
    splitPaymentOption?.completed_payment_method,
    splitPaymentListItem?.completedPaymentMethod,
    splitPaymentOption?.completedPaymentMethod
  );
  const defaultAmount = getFirstDefinedValue(
    splitPaymentListItem?.default_amount,
    splitPaymentOption?.default_amount,
    splitPaymentListItem?.defaultAmount,
    splitPaymentOption?.defaultAmount
  );
  const isSplitCodAvailable = isSplitPayValue(
    splitPaymentListItem?.is_split_cod_available ?? false
  );

  const splitPaymentConfig = {
    aggregatorName:
      splitPaymentListItem?.aggregator_name ||
      splitPaymentOption?.aggregator_name,
    aggregator_name:
      splitPaymentListItem?.aggregator_name ||
      splitPaymentOption?.aggregator_name,
    amountPrefix,
    activePaymentIndex: completedSplitCount,
    availabilityLabel: getSplitPaymentAvailabilityLabel(remainingSplits),
    availableSplits: remainingSplits,
    code: splitPaymentListItem?.code || splitPaymentOption?.name,
    completedSplitCount,
    count: totalSplits,
    displayName:
      splitPaymentOption?.display_name || splitPaymentListItem?.display_name,
    enabled: Boolean(splitPaymentOption),
    isSplitCodAvailable,
    is_split_cod_available: isSplitCodAvailable,
    label:
      splitPaymentOption?.display_name ||
      splitPaymentListItem?.display_name ||
      "Split Payment",
    logoUrl: splitPaymentListItem?.logo_url || null,
    minTransactionAmount: getFirstDefinedValue(
      minTransactionLimit?.value,
      splitPaymentListItem?.min_transaction_amount,
      splitPaymentOption?.min_transaction_amount,
      splitPaymentListItem?.minTransactionAmount,
      splitPaymentOption?.minTransactionAmount
    ),
    minTransactionLimit,
    min_transaction_limit: minTransactionLimit,
    merchantCode:
      splitPaymentListItem?.merchant_code || splitPaymentOption?.name,
    merchant_code:
      splitPaymentListItem?.merchant_code || splitPaymentOption?.name,
    name: splitPaymentOption?.name || splitPaymentListItem?.name,
    paymentMode: splitPaymentListItem?.code || splitPaymentOption?.name,
    payment_mode: splitPaymentListItem?.code || splitPaymentOption?.name,
    remainingAmount:
      splitPaymentListItem?.remaining_amount ??
      splitPaymentOption?.remaining_amount,
    remaining_amount:
      splitPaymentListItem?.remaining_amount ??
      splitPaymentOption?.remaining_amount,
    remainingSplits,
    remaining_splits: remainingSplits,
    splitCount: totalSplits,
    summaryPayments: getSplitPaymentSummaryPayments(
      totalSplits,
      remainingSplits
    ),
    totalSplits,
    total_splits: totalSplits,
  };

  if (completedPaymentMethod !== undefined) {
    splitPaymentConfig.completedPaymentMethod = completedPaymentMethod;
  }

  if (defaultAmount !== undefined) {
    splitPaymentConfig.defaultAmount = defaultAmount;
  }

  return splitPaymentConfig;
}

function getNormalizedOrderIdentifier(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
}

function getOrderBreakupItem(orderData, matchers = []) {
  const normalizedMatchers = matchers.map(getNormalizedOrderIdentifier);

  return orderData?.breakup_values?.find((item) => {
    const identifier = getNormalizedOrderIdentifier(
      `${item?.key || ""} ${item?.name || ""} ${item?.display || ""}`
    );

    return normalizedMatchers.some((matcher) => identifier.includes(matcher));
  });
}

function getOrderBreakupExactItem(orderData, matchers = []) {
  const normalizedMatchers = matchers.map(getNormalizedOrderIdentifier);

  return orderData?.breakup_values?.find((item) => {
    const identifiers = [item?.key, item?.name, item?.display].map(
      getNormalizedOrderIdentifier
    );

    return identifiers.some((identifier) =>
      normalizedMatchers.includes(identifier)
    );
  });
}

function mergePaymentInfoAmount(existingPaymentInfo, paymentInfo) {
  if (!existingPaymentInfo) {
    return {
      ...paymentInfo,
      amount: Number(paymentInfo?.amount) || 0,
    };
  }

  return {
    ...paymentInfo,
    ...existingPaymentInfo,
    amount:
      (Number(existingPaymentInfo?.amount) || 0) +
      (Number(paymentInfo?.amount) || 0),
    currency_code:
      existingPaymentInfo?.currency_code || paymentInfo?.currency_code,
    currency_symbol:
      existingPaymentInfo?.currency_symbol || paymentInfo?.currency_symbol,
    logo: existingPaymentInfo?.logo || paymentInfo?.logo,
  };
}

function getOrderPaymentInfos(orderData) {
  if (!orderData?.shipments?.length) {
    return (orderData?.payment_info || []).filter(Boolean);
  }

  const paymentInfosBySplitIndex = [];

  (orderData?.shipments || []).forEach((shipment) => {
    (shipment?.payment_info || [])
      .filter(Boolean)
      .forEach((paymentInfo, index) => {
        paymentInfosBySplitIndex[index] = mergePaymentInfoAmount(
          paymentInfosBySplitIndex[index],
          paymentInfo
        );
      });
  });

  return paymentInfosBySplitIndex.filter(Boolean);
}

function isCompletedSplitPayment(paymentInfo) {
  const status = getNormalizedOrderIdentifier(paymentInfo?.status);

  return ["paid", "success", "successful", "complete", "completed"].includes(
    status
  );
}

function getOrderCurrencySymbol(orderData, fallbackSymbol) {
  return (
    orderData?.breakup_values?.find((item) => item?.currency_symbol)
      ?.currency_symbol ||
    orderData?.shipments?.find((shipment) => shipment?.prices?.currency_symbol)
      ?.prices?.currency_symbol ||
    fallbackSymbol
  );
}

function getOrderCurrencyCode(orderData, fallbackCode) {
  return (
    orderData?.breakup_values?.find((item) => item?.currency_code)
      ?.currency_code ||
    orderData?.shipments?.find((shipment) => shipment?.prices?.currency_code)
      ?.prices?.currency_code ||
    fallbackCode
  );
}

function getOrderItemCount(orderData) {
  const shipmentPieces = (orderData?.shipments || []).reduce(
    (total, shipment) => total + (Number(shipment?.total_details?.pieces) || 0),
    0
  );

  if (shipmentPieces) {
    return shipmentPieces;
  }

  return (orderData?.shipments || [])
    .flatMap((shipment) => shipment?.bags || [])
    .reduce((total, bag) => total + (Number(bag?.quantity) || 0), 0);
}

function getOrderPriceSummary(orderData) {
  return (orderData?.shipments || []).reduce(
    (summary, shipment) => {
      const prices = shipment?.prices || {};

      return {
        amountPaid: summary.amountPaid + (Number(prices.amount_paid) || 0),
        discount: summary.discount + (Number(prices.discount) || 0),
        priceEffective:
          summary.priceEffective + (Number(prices.price_effective) || 0),
        priceMarked: summary.priceMarked + (Number(prices.price_marked) || 0),
      };
    },
    {
      amountPaid: 0,
      discount: 0,
      priceEffective: 0,
      priceMarked: 0,
    }
  );
}

function getOrderTotalAmount(orderData) {
  const priceSummary = getOrderPriceSummary(orderData);

  if (priceSummary.priceEffective) {
    return priceSummary.priceEffective;
  }

  const totalBreakup = getOrderBreakupExactItem(orderData, ["total"]);

  if (totalBreakup?.value !== undefined && totalBreakup?.value !== null) {
    return Number(totalBreakup.value) || 0;
  }

  const shipmentTotal = (orderData?.shipments || []).reduce(
    (total, shipment) =>
      total + (Number(shipment?.total_details?.total_price) || 0),
    0
  );

  if (shipmentTotal) {
    return shipmentTotal;
  }

  return getOrderPaymentInfos(orderData).reduce(
    (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
    0
  );
}

function getOrderMarkedAmount(orderData, fallbackAmount) {
  const priceSummary = getOrderPriceSummary(orderData);

  if (priceSummary.priceMarked) {
    return priceSummary.priceMarked;
  }

  const totalMrpBreakup = getOrderBreakupItem(orderData, [
    "total mrp",
    "total marked",
    "mrp",
  ]);

  if (totalMrpBreakup?.value !== undefined && totalMrpBreakup?.value !== null) {
    return Math.abs(Number(totalMrpBreakup.value) || 0);
  }

  const markedAmount = (orderData?.shipments || [])
    .flatMap((shipment) => shipment?.bags || [])
    .reduce((total, bag) => {
      const quantity = Number(bag?.quantity) || 1;
      const priceMarked =
        Number(bag?.prices?.price_marked) ||
        Number(bag?.financial_breakup?.price_marked) ||
        0;

      return total + priceMarked * quantity;
    }, 0);

  return markedAmount || fallbackAmount;
}

function getOrderDiscountAmount(orderData, totalMrp, subtotal) {
  const priceSummary = getOrderPriceSummary(orderData);

  if (priceSummary.discount) {
    return -Math.abs(priceSummary.discount);
  }

  const discountBreakup = getOrderBreakupItem(orderData, ["discount"]);

  if (discountBreakup?.value !== undefined && discountBreakup?.value !== null) {
    return -Math.abs(Number(discountBreakup.value) || 0);
  }

  if (totalMrp > subtotal) {
    return -(totalMrp - subtotal);
  }

  return 0;
}

function getSplitResumeRemainingAmount({
  completedPayments,
  fallbackAmount,
  paidAmount,
  subtotal,
}) {
  const completedPaymentsAmount = completedPayments.reduce(
    (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
    0
  );
  const completedAmount = completedPaymentsAmount || paidAmount || 0;
  const remainingAmount = subtotal - completedAmount;
  const resolvedRemainingAmount =
    remainingAmount > 0 ? remainingAmount : fallbackAmount;

  return Number.isFinite(Number(resolvedRemainingAmount))
    ? roundToDecimals(Number(resolvedRemainingAmount), 2)
    : 0;
}

function getPriceBreakupRow({
  currencyCode,
  currencySymbol,
  display,
  name,
  value,
}) {
  return {
    currency_code: currencyCode,
    currency_symbol: currencySymbol,
    display,
    key: name,
    name,
    value,
  };
}

function isTotalBreakupItem(item) {
  return item?.key === "total" || item?.name === "total";
}

function isAmountToBeCollectedBreakupItem(item) {
  const identifier = String(item?.key || item?.name || item?.display || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();

  return identifier === "amount to be collected";
}

function hasVisibleBreakupValue(item) {
  const value = Number(item?.value);

  return Number.isFinite(value) ? value !== 0 : Boolean(item?.value);
}

function getBreakupItemNumericValue(item) {
  if (item?.value === undefined || item?.value === null) {
    return null;
  }

  const value = Number(item.value);

  return Number.isFinite(value) ? roundToDecimals(value, 2) : null;
}

function getVisibleOrderBreakupValues(orderData, { includeTotal = true } = {}) {
  const breakUpValues = Array.isArray(orderData?.breakup_values)
    ? orderData.breakup_values
    : [];
  const visibleBreakUpValues = breakUpValues.filter(hasVisibleBreakupValue);
  const totalValues = includeTotal
    ? visibleBreakUpValues.filter(isTotalBreakupItem)
    : [];
  const restValues = visibleBreakUpValues.filter(
    (item) => !isTotalBreakupItem(item)
  );

  return [...restValues, ...totalValues];
}

function getSplitResumeCheckoutSummary({
  countryCode,
  currencyCode,
  currencySymbol,
  fallbackAmount,
  fallbackBreakUpValues = [],
  fallbackTotalAmount = 0,
  locale,
  orderData,
  totalSplits,
}) {
  const orderCurrencySymbol = getOrderCurrencySymbol(orderData, currencySymbol);
  const orderCurrencyCode = getOrderCurrencyCode(orderData, currencyCode);
  const currencyLocale = formatLocale(locale, countryCode, true);
  const completedPayments = getOrderPaymentInfos(orderData).filter(
    isCompletedSplitPayment
  );
  const orderPriceSummary = getOrderPriceSummary(orderData);
  const subtotal = Math.max(
    getOrderTotalAmount(orderData),
    fallbackTotalAmount,
    fallbackAmount
  );
  const totalMrp = getOrderMarkedAmount(orderData, subtotal);
  const discount = getOrderDiscountAmount(orderData, totalMrp, subtotal);
  const amountToBeCollectedBreakup = orderData?.breakup_values?.find(
    isAmountToBeCollectedBreakupItem
  );
  const amountToBeCollected = getBreakupItemNumericValue(
    amountToBeCollectedBreakup
  );
  const rawFallbackBreakUpValues = Array.isArray(fallbackBreakUpValues)
    ? fallbackBreakUpValues
    : [];
  const fallbackTotalBreakupAmount = getBreakupItemNumericValue(
    rawFallbackBreakUpValues.find(isTotalBreakupItem)
  );
  const calculatedRemainingAmount = getSplitResumeRemainingAmount({
    completedPayments,
    fallbackAmount,
    paidAmount: orderPriceSummary.amountPaid,
    subtotal,
  });
  const remainingAmount = amountToBeCollectedBreakup
    ? amountToBeCollected
    : fallbackAmount || fallbackTotalBreakupAmount || calculatedRemainingAmount;
  const baseSplitCount = Number(totalSplits) || 0;
  const splitCount = baseSplitCount
    ? Math.max(baseSplitCount, completedPayments.length)
    : completedPayments.length + 1;
  const payments = Array.from({ length: splitCount }, (_, index) => {
    const paymentInfo = completedPayments[index];

    if (paymentInfo) {
      return {
        amount: currencyFormat(
          Number(paymentInfo.amount) || 0,
          orderCurrencySymbol,
          currencyLocale,
          null,
          true
        ),
        method: paymentInfo?.display_name
          ? `via ${paymentInfo.display_name}`
          : "",
        status: "done",
        title: `Payment ${index + 1}`,
      };
    }

    if (index === completedPayments.length) {
      return {
        amount: remainingAmount
          ? currencyFormat(
              remainingAmount,
              orderCurrencySymbol,
              currencyLocale,
              null,
              true
            )
          : "",
        status: "ongoing",
        title: `Payment ${index + 1}`,
      };
    }

    return {
      amount: "",
      status: "pending",
      title: `Payment ${index + 1}`,
    };
  });
  const orderBreakUpValues = getVisibleOrderBreakupValues(orderData, {
    includeTotal: false,
  }).filter((item) => !isAmountToBeCollectedBreakupItem(item));
  const cartBreakUpValues = rawFallbackBreakUpValues
    .filter(hasVisibleBreakupValue)
    .filter(
      (item) =>
        !isTotalBreakupItem(item) && !isAmountToBeCollectedBreakupItem(item)
    );
  const shouldUseCartBreakUpValues = Boolean(
    !orderBreakUpValues.length && cartBreakUpValues.length
  );
  const generatedBreakUpValues =
    orderBreakUpValues.length || shouldUseCartBreakUpValues
      ? []
      : [
          getPriceBreakupRow({
            currencyCode: orderCurrencyCode,
            currencySymbol: orderCurrencySymbol,
            display: "Total MRP",
            name: "total_mrp",
            value: totalMrp,
          }),
          getPriceBreakupRow({
            currencyCode: orderCurrencyCode,
            currencySymbol: orderCurrencySymbol,
            display: "Discount",
            name: "discount",
            value: discount,
          }),
          getPriceBreakupRow({
            currencyCode: orderCurrencyCode,
            currencySymbol: orderCurrencySymbol,
            display: "Subtotal",
            name: "subtotal",
            value: subtotal,
          }),
        ].filter(hasVisibleBreakupValue);
  const breakUpValues = [
    ...orderBreakUpValues,
    ...(shouldUseCartBreakUpValues ? cartBreakUpValues : []),
    ...generatedBreakUpValues,
    ...completedPayments.map((paymentInfo, index) => {
      const paymentDisplayName = String(paymentInfo?.display_name || "").trim();

      return getPriceBreakupRow({
        currencyCode: orderCurrencyCode,
        currencySymbol: orderCurrencySymbol,
        display: `Payment ${index + 1}${
          paymentDisplayName ? ` (${paymentDisplayName})` : ""
        }`,
        name: `payment_${index + 1}`,
        value: -(Number(paymentInfo?.amount) || 0),
      });
    }),
    getPriceBreakupRow({
      currencyCode: orderCurrencyCode,
      currencySymbol: orderCurrencySymbol,
      display: "Amount To Be Collected",
      name: "total",
      value: remainingAmount,
    }),
  ].filter((item) => hasVisibleBreakupValue(item) || isTotalBreakupItem(item));

  return {
    breakUpValues,
    completedSplitCount: completedPayments.length,
    itemCount: getOrderItemCount(orderData),
    payments,
    remainingAmount,
    splitCount,
    totalAmount: subtotal,
  };
}

const CheckoutBlocksContext = createContext(null);

export function Component(props) {
  const confirmation = useContext(CheckoutAddressConfirmationContext);
  const checkout = useContext(CheckoutBlocksContext);
  if (confirmation) return <CheckoutConfirmationSection {...props} />;
  if (checkout) return checkout.renderBlocks(props);
  return <CheckoutProvider {...props} />;
}

export function CheckoutProvider({
  props = {},
  globalConfig = {},
  blocks = [],
  children,
}) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");
  const { language, countryCode } = useGlobalStore(fpi.getters.i18N_DETAILS);
  const locale = language?.locale;
  const bagData = useGlobalStore(fpi?.getters?.CART_ITEMS) || {};
  const { shipments } = useGlobalStore(fpi.getters.SHIPMENTS) || {};
  const isLoggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const { buybox, fulfillment_option } = useGlobalStore(
    fpi.getters.APP_FEATURES
  );
  const breakupValues = bagData?.breakup_values?.display || [];
  const rawCartTotalAmount = getSplitPaymentNumericAmount(
    bagData?.breakup_values?.raw?.total
  );
  const cartItemCount =
    bagData?.user_cart_items_count ||
    bagData?.items?.reduce((total, item) => total + (item?.quantity || 0), 0) ||
    0;

  // Calculate total price from breakupValues
  const totalPrice = useMemo(() => {
    if (!breakupValues || breakupValues.length === 0) return 0;
    // Use "total" key which represents the final payable amount after all discounts
    const total = breakupValues.find((val) => val.key === "total");
    return total?.value ?? 0;
  }, [breakupValues]);

  const checkoutLocation = useLocation();
  const initialParams = new URLSearchParams(checkoutLocation.search);
  const confirmedAddress = isCheckoutAddressConfirmed(
    fpi,
    checkoutLocation.state,
    {
      cartId: initialParams.get("id"),
      addressId: initialParams.get("address_id"),
      buyNow: initialParams.get("buy_now") === "true",
    }
  );
  const [showShipment, setShowShipment] = useState(confirmedAddress);
  const [showPayment, setShowPayment] = useState(false);
  const [currentStepIdx, setCurrentStepIdx] = useState(
    confirmedAddress ? 1 : 0
  );
  const [isApiLoading, setIsApiLoading] = useState(true);
  const [checkoutLoadError, setCheckoutLoadError] = useState(false);
  const [checkoutLoadAttempt, setCheckoutLoadAttempt] = useState(0);
  // Payment-return loads (failed / cancelled payment redirects back to checkout)
  // need payment options once shipments have loaded; see the effect after useAddress.
  const [isPaymentReturnOptionsPending, setIsPaymentReturnOptionsPending] =
    useState(false);
  // Set when a payment-return load got no cart totals back (error or empty
  // breakup): the price summary and payment section would otherwise stay empty.
  const [
    isPaymentReturnCartRecoveryPending,
    setIsPaymentReturnCartRecoveryPending,
  ] = useState(false);
  // Identifies the latest recovery request so a superseded response (e.g. one
  // still in flight when the shopper retries) cannot overwrite newer state.
  const paymentReturnRecoveryRequestRef = useRef(0);
  const initialShipmentRequest = useRef(null);
  // The checkout controller owns the initial cart fetch on this page.
  const { onPriceDetailsClick, cartData } = useCart(fpi, false);
  const steps = [
    { label: t("resource.checkout.address") },
    { label: t("resource.checkout.summary") },
    { label: t("resource.checkout.payment") },
  ];

  const { getFormattedPromise } = useDeliverPromise({ fpi });

  const { isCheckoutMap, mapApiKey } = useGoogleMapConfig({ fpi });
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const buy_now = searchParams.get("buy_now") || false;
  const isBuyNowCheckout = buy_now === "true";
  const error = searchParams.get("error");
  const transactionFailed = searchParams.get("failed");
  const urlCartId = searchParams.get("id");
  const isFailedSplitCheckoutReturn = Boolean(
    transactionFailed && isStoredSplitCheckoutCurrent(urlCartId)
  );
  const address_id =
    searchParams.get("address_id") ||
    (isFailedSplitCheckoutReturn
      ? getSessionValue(SPLIT_ADDRESS_STORAGE_KEY)
      : "");
  const billing_address_id =
    searchParams.get("billing_address_id") ||
    (isFailedSplitCheckoutReturn
      ? getSessionValue(SPLIT_BILLING_ADDRESS_STORAGE_KEY)
      : "");
  const payment_mode = searchParams.get("payment_mode");
  const aggregator_name = searchParams.get("aggregator_name");
  const splitResumeParam = searchParams.get("resumeSplit");
  const splitCodParam =
    searchParams.get("split_cod") || searchParams.get("splitCod");
  const splitOrderIdParam =
    searchParams.get("split_order_id") ||
    searchParams.get("order_id") ||
    (isFailedSplitCheckoutReturn
      ? getSessionValue(SPLIT_ORDER_STORAGE_KEY)
      : "");
  const splitResumeAmountParam =
    getSplitPaymentNumericAmount(
      searchParams.get("remaining_amount") || searchParams.get("amount")
    ) ||
    (isFailedSplitCheckoutReturn
      ? getNumericSessionValue(SPLIT_REMAINING_AMOUNT_STORAGE_KEY, urlCartId)
      : 0);
  const splitOriginalAmountParam =
    getSplitPaymentNumericAmount(searchParams.get("total_amount")) ||
    (isFailedSplitCheckoutReturn
      ? getNumericSessionValue(SPLIT_TOTAL_AMOUNT_STORAGE_KEY, urlCartId)
      : 0);
  const splitTotalParam = getSplitNumber(
    searchParams.get("total_splits"),
    isFailedSplitCheckoutReturn
      ? getNumericSessionValue(SPLIT_TOTAL_STORAGE_KEY, urlCartId)
      : 0
  );
  const splitRemainingParam = getSplitNumber(
    searchParams.get("remaining_splits")
  );
  const { showSnackbar } = useSnackbar();
  const showApiErrorSnackbar = (res) => {
    if (res?.errors?.[0]?.message?.length > 0) {
      showSnackbar(res.errors[0].message, "error");
    }
  };
  const isResumingSplitPayment =
    !isBuyNowCheckout &&
    Boolean(splitOrderIdParam) &&
    (isSplitPayValue(splitResumeParam) || isFailedSplitCheckoutReturn);
  const isSplitCodResumePayment = Boolean(
    isResumingSplitPayment &&
    (isSplitPayValue(splitCodParam) ||
      isSplitPayValue(getSessionValue(SPLIT_COD_STORAGE_KEY)))
  );

  const cartComment = useCartComment({ fpi, cartData: bagData });
  const { ...payment } = usePayment(fpi);
  const { proceedToPay } = payment;
  payment.proceedToPay = (...args) => {
    if (
      !isResumingSplitPayment &&
      (address.addressUpdatePending?.current ||
        isShipmentLoading ||
        isCartValid === false)
    )
      return Promise.resolve(false);
    return proceedToPay(...args);
  };
  const { getTotalValue, isCreditNoteApplied, fetchCreditNoteBalance } =
    payment;
  const customValues = useGlobalStore(fpi.getters.CUSTOM_VALUE) || {};
  const {
    countryDetails,
    checkoutMiniCartCartUpdatedAt,
    checkoutSplitPaymentAmount = "",
    checkoutSplitCodPaymentActive = false,
    checkoutSplitPaymentOrderId = "",
    checkoutSplitPaymentSelected = false,
    currentStep = null,
    splitPay = false,
  } = customValues;

  const [cancelQrPayment, setCancelQrPayment] = useState(null);
  const [splitPaymentState, setSplitPaymentState] = useState({
    amount: isResumingSplitPayment ? checkoutSplitPaymentAmount || "" : "",
    selected: Boolean(isResumingSplitPayment),
  });
  const [isSplitPaymentSummaryVisible, setIsSplitPaymentSummaryVisible] =
    useState(Boolean(isResumingSplitPayment));
  const [isPaymentOptionsRefreshing, setIsPaymentOptionsRefreshing] =
    useState(false);
  const [arePaymentOptionsReady, setArePaymentOptionsReady] = useState(false);
  const paymentOptionsRequestId = useRef(0);
  const [hasSplitPaymentOptionsError, setHasSplitPaymentOptionsError] =
    useState(false);
  const [isSplitCreditNoteOrderCreated, setIsSplitCreditNoteOrderCreated] =
    useState(false);
  const [checkoutAmount, setCheckoutAmount] = useState(0);
  const [splitResumeOrderData, setSplitResumeOrderData] = useState(null);
  const [isSplitResumeOrderLoading, setIsSplitResumeOrderLoading] =
    useState(false);
  const [
    hasSplitResumeOrderRequestCompleted,
    setHasSplitResumeOrderRequestCompleted,
  ] = useState(false);
  // For buy_now flows, prioritize URL cart ID (extension APIs may create new carts)
  const cart_id =
    (isBuyNowCheckout || isResumingSplitPayment) && urlCartId
      ? urlCartId
      : cartData?.id || bagData?.id || urlCartId;
  const currentSplitCheckoutId = urlCartId || cart_id || "";
  const hasStaleSplitPaymentOrderContext = useMemo(
    () =>
      Boolean(
        !isResumingSplitPayment &&
        currentSplitCheckoutId &&
        hasStoredSplitCartContextMismatch(
          currentSplitCheckoutId,
          cartItemCount,
          totalPrice
        )
      ),
    [cartItemCount, currentSplitCheckoutId, isResumingSplitPayment, totalPrice]
  );
  const storedSplitOrderId = useMemo(
    () =>
      getStoredSplitOrderId(currentSplitCheckoutId, cartItemCount, totalPrice),
    [cartItemCount, currentSplitCheckoutId, totalPrice]
  );
  const { isLoading, setIsLoading, isPaymentLoading = false } = payment;
  const { app_features } = useGlobalStore(fpi.getters.CONFIGURATION) || {};
  const { order = {} } = app_features || {};
  const { user_id = "" } = useGlobalStore(fpi.getters.USER_DATA) || {};

  const isHandlingBrowserBack = useRef(false);
  const currentStepIdxRef = useRef(0);
  const checkoutAmountRef = useRef(0);
  const previousStepIdx = useRef(0);
  const pendingCurrentStepSync = useRef(confirmedAddress ? 1 : null);
  const lastCurrentStepIdx = useRef(currentStepIdx);
  const navigateRef = useRef(navigate);
  const lastProcessedMiniCartUpdateAt = useRef(null);
  const splitPaymentOrderRequest = useRef({
    amount: checkoutSplitPaymentAmount || "",
    orderId:
      checkoutSplitPaymentOrderId ||
      (isResumingSplitPayment ? splitOrderIdParam : storedSplitOrderId) ||
      "",
  });
  const splitPaymentOrderPromise = useRef(null);
  const splitPaymentStarted = useRef(isResumingSplitPayment);
  const splitPaymentSelectedRef = useRef(isResumingSplitPayment);
  const splitPaymentRoutesOrderId = useRef("");
  const splitResumeSetupKey = useRef("");
  const splitPaymentOrderCreationPending = useRef(false);
  const splitPaymentRequiresFreshOrder = useRef(false);
  const persistedSplitPay = useRef(isResumingSplitPayment);
  const hasInitializedFreshSplitState = useRef(false);
  const previousFreshSplitCartContextKey = useRef("");
  const initializedBuyNowCheckoutKey = useRef("");
  const removeAppliedCouponRef = useRef(() => Promise.resolve(false));
  const lastEnabledSplitPaymentConfig = useRef(null);
  const setLatestCheckoutAmount = useCallback((value) => {
    setCheckoutAmount((currentAmount) => {
      const nextAmount =
        typeof value === "function" ? value(currentAmount) : value;

      checkoutAmountRef.current = nextAmount;
      return nextAmount;
    });
  }, []);
  const currencySymbol = useMemo(
    () => countryDetails?.currency?.symbol || bagData?.currency?.symbol || "₹",
    [bagData?.currency?.symbol, countryDetails?.currency?.symbol]
  );

  const resetFreshSplitPaymentState = useCallback(() => {
    clearSplitPaymentSessionStorage();
    splitPaymentOrderRequest.current = { amount: "", orderId: "" };
    splitPaymentRoutesOrderId.current = "";
    splitPaymentStarted.current = false;
    splitPaymentSelectedRef.current = false;
    splitPaymentOrderCreationPending.current = false;
    splitPaymentRequiresFreshOrder.current = false;
    persistedSplitPay.current = false;
    previousFreshSplitCartContextKey.current = "";
    setIsSplitPaymentSummaryVisible(false);
    setIsSplitCreditNoteOrderCreated(false);
    setSplitPaymentState({ amount: "", selected: false });
    fpi.custom.setValue("splitPay", false);
    fpi.custom.setValue("checkoutSplitPaymentSelected", false);
    fpi.custom.setValue("checkoutSplitPaymentAmount", "");
    fpi.custom.setValue("checkoutSplitPaymentOrderId", "");
    fpi.custom.setValue("checkoutSplitPaymentRemainingAmount", "");
    fpi.custom.setValue("checkoutSplitPaymentUseRemainingAmount", false);
    fpi.custom.setValue("checkoutSplitCodPaymentActive", false);
  }, [fpi]);

  useEffect(() => {
    if (
      !isFailedSplitCheckoutReturn ||
      isSplitPayValue(splitResumeParam) ||
      !splitOrderIdParam
    ) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("resumeSplit", "true");
    nextParams.set("split_order_id", splitOrderIdParam);

    if (address_id) {
      nextParams.set("address_id", address_id);
    }
    if (billing_address_id) {
      nextParams.set("billing_address_id", billing_address_id);
    }
    if (splitResumeAmountParam) {
      nextParams.set("remaining_amount", String(splitResumeAmountParam));
    }
    if (splitOriginalAmountParam) {
      nextParams.set("total_amount", String(splitOriginalAmountParam));
    }
    if (splitTotalParam) {
      nextParams.set("total_splits", String(splitTotalParam));
    }

    setSearchParams(nextParams, { replace: true });
  }, [
    address_id,
    billing_address_id,
    isFailedSplitCheckoutReturn,
    searchParams,
    setSearchParams,
    splitOrderIdParam,
    splitOriginalAmountParam,
    splitResumeAmountParam,
    splitResumeParam,
    splitTotalParam,
  ]);

  useEffect(() => {
    if (!searchParams.has("splitPay")) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("splitPay");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  useEffect(() => {
    if (hasInitializedFreshSplitState.current || isResumingSplitPayment) {
      return;
    }

    hasInitializedFreshSplitState.current = true;
    resetFreshSplitPaymentState();
  }, [isResumingSplitPayment, resetFreshSplitPaymentState]);

  useEffect(() => {
    if (
      isResumingSplitPayment ||
      !currentSplitCheckoutId ||
      !hasStoredSplitCheckoutMismatch(currentSplitCheckoutId)
    ) {
      return;
    }

    resetFreshSplitPaymentState();
  }, [
    currentSplitCheckoutId,
    isResumingSplitPayment,
    resetFreshSplitPaymentState,
  ]);

  useEffect(() => {
    if (
      isResumingSplitPayment ||
      !currentSplitCheckoutId ||
      !hasStoredSplitCartContextMismatch(currentSplitCheckoutId, cartItemCount)
    ) {
      return;
    }

    resetFreshSplitPaymentState();
  }, [
    cartItemCount,
    currentSplitCheckoutId,
    isResumingSplitPayment,
    resetFreshSplitPaymentState,
  ]);

  useEffect(() => {
    if (
      isResumingSplitPayment ||
      !currentSplitCheckoutId ||
      !hasStaleSplitPaymentOrderContext
    ) {
      return;
    }

    splitPaymentOrderPromise.current = null;
    splitPaymentRoutesOrderId.current = "";
    splitPaymentOrderRequest.current = {
      amount:
        splitPaymentOrderRequest.current.amount ||
        splitPaymentState.amount ||
        checkoutSplitPaymentAmount ||
        "",
      orderId: "",
    };
    fpi.custom.setValue("checkoutSplitPaymentOrderId", "");
    if (isRunningOnClient()) {
      try {
        sessionStorage.removeItem(SPLIT_ORDER_STORAGE_KEY);
      } catch (error) {
        // Ignore storage failures so checkout can continue normally.
      }
    }
  }, [
    cartItemCount,
    checkoutSplitPaymentAmount,
    currentSplitCheckoutId,
    fpi,
    hasStaleSplitPaymentOrderContext,
    isResumingSplitPayment,
    splitPaymentState.amount,
  ]);

  useEffect(() => {
    if (isResumingSplitPayment) {
      return;
    }

    if (isSplitPayValue(checkoutSplitCodPaymentActive)) {
      return;
    }

    const cartContextKey = [
      currentSplitCheckoutId || cart_id || "",
      getSplitPaymentNumericAmount(cartItemCount),
    ].join(":");

    if (!cartContextKey || cartContextKey === "::") {
      return;
    }

    if (!previousFreshSplitCartContextKey.current) {
      previousFreshSplitCartContextKey.current = cartContextKey;
      return;
    }

    if (previousFreshSplitCartContextKey.current === cartContextKey) {
      return;
    }

    previousFreshSplitCartContextKey.current = cartContextKey;

    const hasFreshSplitState = Boolean(
      splitPaymentState.selected ||
      splitPaymentSelectedRef.current ||
      isSplitPayValue(checkoutSplitPaymentSelected) ||
      isSplitPayValue(splitPay) ||
      checkoutSplitPaymentAmount ||
      checkoutSplitPaymentOrderId ||
      checkoutSplitCodPaymentActive
    );

    if (!hasFreshSplitState) {
      return;
    }

    resetFreshSplitPaymentState();
  }, [
    cartItemCount,
    cart_id,
    checkoutSplitCodPaymentActive,
    checkoutSplitPaymentAmount,
    checkoutSplitPaymentOrderId,
    checkoutSplitPaymentSelected,
    currentSplitCheckoutId,
    isResumingSplitPayment,
    resetFreshSplitPaymentState,
    splitPay,
    splitPaymentState.selected,
  ]);

  const splitStoredTotalAmount = useMemo(
    () =>
      getNumericSessionValue(
        SPLIT_TOTAL_AMOUNT_STORAGE_KEY,
        currentSplitCheckoutId
      ),
    [currentSplitCheckoutId]
  );
  const splitStoredRemainingAmount = useMemo(
    () =>
      getNumericSessionValue(
        SPLIT_REMAINING_AMOUNT_STORAGE_KEY,
        currentSplitCheckoutId
      ),
    [currentSplitCheckoutId]
  );
  const splitStoredTotalSplits = getNumericSessionValue(
    SPLIT_TOTAL_STORAGE_KEY,
    currentSplitCheckoutId
  );
  const splitResumeDisplayAmount =
    splitResumeAmountParam || splitStoredRemainingAmount || checkoutAmount;
  const splitResumeOriginalAmount =
    splitOriginalAmountParam || splitStoredTotalAmount;
  const canUseSplitPayment = isLoggedIn === true;
  const splitPaymentOption = useMemo(
    () =>
      canUseSplitPayment ? getSplitPaymentOption(payment?.paymentOption) : null,
    [canUseSplitPayment, payment?.paymentOption]
  );
  const splitCodChargeAmount = useMemo(
    () => getCodChargesFromPaymentOption(payment?.paymentOption),
    [payment?.paymentOption]
  );
  const isFreshSplitPaymentSelected = Boolean(
    !isResumingSplitPayment &&
    (splitPaymentState.selected || splitPaymentSelectedRef.current)
  );
  const isFreshSplitPaymentSelectedFromCustom = Boolean(
    !isResumingSplitPayment &&
    canUseSplitPayment &&
    isSplitPayValue(checkoutSplitPaymentSelected)
  );
  const splitCouponValidationPayload = useMemo(
    () => ({
      addressId: address_id,
      aggregatorName: "split",
      buyNow: buy_now === "true",
      id: cart_id,
      merchantCode: "split",
      paymentIdentifier: "split",
      paymentMode: "split",
    }),
    [address_id, buy_now, cart_id]
  );
  const validateAppliedSplitCoupon = useCallback(
    () => fpi.executeGQL(VALIDATE_COUPON, splitCouponValidationPayload),
    [fpi, splitCouponValidationPayload]
  );
  const resolvedSplitPaymentConfig = useMemo(() => {
    const responseConfig = getSplitPaymentConfigFromOption(
      splitPaymentOption,
      currencySymbol,
      payment?.paymentOption
    );
    const hasResponseSplitConfig = responseConfig.enabled === true;

    if (hasResponseSplitConfig) {
      lastEnabledSplitPaymentConfig.current = responseConfig;
    }

    const shouldUseLastSplitConfig = Boolean(
      !hasResponseSplitConfig &&
      !isResumingSplitPayment &&
      isFreshSplitPaymentSelected &&
      lastEnabledSplitPaymentConfig.current?.enabled
    );
    const baseResponseConfig = shouldUseLastSplitConfig
      ? lastEnabledSplitPaymentConfig.current
      : responseConfig;

    return {
      ...baseResponseConfig,
      ...(payment?.splitPaymentConfig || {}),
      amountPrefix: currencySymbol,
      checkboxDisabled:
        isResumingSplitPayment ||
        isSplitCreditNoteOrderCreated ||
        payment?.splitPaymentConfig?.checkboxDisabled,
      defaultSelected: Boolean(
        canUseSplitPayment &&
        (isResumingSplitPayment || isFreshSplitPaymentSelected)
      ),
      disableCheckbox:
        isResumingSplitPayment ||
        isSplitCreditNoteOrderCreated ||
        payment?.splitPaymentConfig?.disableCheckbox,
      enabled:
        canUseSplitPayment &&
        baseResponseConfig.enabled &&
        payment?.splitPaymentConfig?.enabled !== false,
      isCreditNoteApplied: Boolean(
        isCreditNoteApplied || payment?.storeCreditApplied?.isApplied
      ),
      is_credit_note_applied: Boolean(
        isCreditNoteApplied || payment?.storeCreditApplied?.isApplied
      ),
      isCheckboxDisabled:
        isResumingSplitPayment ||
        isSplitCreditNoteOrderCreated ||
        payment?.splitPaymentConfig?.isCheckboxDisabled,
      shouldValidateSplitCouponFirst: Boolean(
        isResumingSplitPayment ||
        isFreshSplitPaymentSelected ||
        isFreshSplitPaymentSelectedFromCustom
      ),
      should_validate_split_coupon_first: Boolean(
        isResumingSplitPayment ||
        isFreshSplitPaymentSelected ||
        isFreshSplitPaymentSelectedFromCustom
      ),
      splitCouponValidationPayload,
      split_coupon_validation_payload: splitCouponValidationPayload,
      onAppliedCouponValidate: validateAppliedSplitCoupon,
      onAppliedCouponRemove: () => removeAppliedCouponRef.current(),
    };
  }, [
    currencySymbol,
    canUseSplitPayment,
    isCreditNoteApplied,
    isSplitCreditNoteOrderCreated,
    isFreshSplitPaymentSelected,
    isFreshSplitPaymentSelectedFromCustom,
    isResumingSplitPayment,
    payment?.splitPaymentConfig,
    payment?.storeCreditApplied?.isApplied,
    splitCouponValidationPayload,
    splitPaymentOption,
    validateAppliedSplitCoupon,
  ]);
  const responseSplitTotalSplits = Math.max(
    resolvedSplitPaymentConfig.totalSplits || 0,
    resolvedSplitPaymentConfig.splitCount || 0,
    resolvedSplitPaymentConfig.count || 0
  );
  const responseSplitRemainingSplits = getSplitNumber(
    getFirstDefinedValue(
      resolvedSplitPaymentConfig.remainingSplits,
      resolvedSplitPaymentConfig.remaining_splits,
      resolvedSplitPaymentConfig.availableSplits,
      resolvedSplitPaymentConfig.available_splits
    ),
    0
  );
  const splitResumeTotalSplits = Math.max(
    splitTotalParam,
    responseSplitTotalSplits,
    splitStoredTotalSplits
  );
  const splitResumeSummary = useMemo(
    () =>
      getSplitResumeCheckoutSummary({
        countryCode,
        currencyCode: bagData?.currency?.code || countryDetails?.currency?.code,
        currencySymbol,
        fallbackAmount: splitResumeDisplayAmount,
        fallbackBreakUpValues: breakupValues,
        fallbackTotalAmount: splitResumeOriginalAmount,
        locale,
        orderData: splitResumeOrderData,
        totalSplits: splitResumeTotalSplits,
      }),
    [
      bagData?.currency?.code,
      countryCode,
      countryDetails?.currency?.code,
      currencySymbol,
      breakupValues,
      locale,
      splitResumeDisplayAmount,
      splitResumeOriginalAmount,
      splitResumeOrderData,
      splitResumeTotalSplits,
    ]
  );
  const baseDisplayedBreakupValues =
    isResumingSplitPayment && splitResumeSummary.breakUpValues.length
      ? splitResumeSummary.breakUpValues
      : breakupValues;
  const baseDisplayedCodChargeAmount = useMemo(() => {
    const codCharge = baseDisplayedBreakupValues?.find((item) => {
      const identifier = String(item?.key || item?.name || item?.display || "")
        .toLowerCase()
        .replace(/[_-]+/g, " ")
        .trim();

      return identifier === "cod charge" || identifier === "cod charges";
    });

    return getSplitPaymentNumericAmount(codCharge?.value);
  }, [baseDisplayedBreakupValues]);
  const displayedBreakupValues = useMemo(() => {
    if (!isSplitCodResumePayment || !splitCodChargeAmount) {
      return baseDisplayedBreakupValues;
    }

    const currencyItem =
      baseDisplayedBreakupValues?.find(
        (item) => item?.currency_symbol || item?.currency_code
      ) || {};
    const codChargeRow = getPriceBreakupRow({
      currencyCode: currencyItem?.currency_code,
      currencySymbol: currencyItem?.currency_symbol || currencySymbol,
      display: "COD charge",
      name: "cod_charge",
      value: splitCodChargeAmount,
    });
    let hasInsertedCodCharge = false;

    const values = (baseDisplayedBreakupValues || []).flatMap((item) => {
      const display = String(item?.display || "")
        .trim()
        .toLowerCase();
      const nextItem =
        display === "amount to be collected"
          ? {
              ...item,
              value: roundToDecimals(
                getSplitPaymentNumericAmount(item?.value) +
                  splitCodChargeAmount,
                2
              ),
            }
          : item;

      if (
        !baseDisplayedCodChargeAmount &&
        !hasInsertedCodCharge &&
        isTotalBreakupItem(item)
      ) {
        hasInsertedCodCharge = true;
        return [codChargeRow, nextItem];
      }

      return [nextItem];
    });

    if (baseDisplayedCodChargeAmount || hasInsertedCodCharge) {
      return values;
    }

    return [...values, codChargeRow];
  }, [
    baseDisplayedBreakupValues,
    baseDisplayedCodChargeAmount,
    currencySymbol,
    isSplitCodResumePayment,
    splitCodChargeAmount,
  ]);
  const displayedTotalAmount = useMemo(() => {
    const total = displayedBreakupValues?.find((item) => item?.key === "total");

    return getSplitPaymentNumericAmount(total?.value);
  }, [displayedBreakupValues]);
  const displayedCodChargeAmount = useMemo(() => {
    const codCharge = displayedBreakupValues?.find((item) => {
      const identifier = String(item?.key || item?.name || item?.display || "")
        .toLowerCase()
        .replace(/[_-]+/g, " ")
        .trim();

      return identifier === "cod charge" || identifier === "cod charges";
    });

    return getSplitPaymentNumericAmount(codCharge?.value);
  }, [displayedBreakupValues]);
  const displayedCartItemCount =
    isResumingSplitPayment && splitResumeSummary.itemCount
      ? splitResumeSummary.itemCount
      : cartItemCount;
  const splitResumeActivePaymentIndex = splitResumeSummary.payments.findIndex(
    (paymentItem) => paymentItem.status === "ongoing"
  );
  const splitResumeCompletedSplitCount =
    splitResumeSummary.completedSplitCount ||
    splitResumeSummary.payments.filter((paymentItem) =>
      ["complete", "completed", "done", "paid", "success"].includes(
        String(paymentItem?.status || "").toLowerCase()
      )
    ).length;
  const splitResumeTotalSplitCount =
    splitResumeSummary.splitCount ||
    splitResumeSummary.payments.length ||
    splitResumeTotalSplits;
  const splitResumeRemainingSplitValue = getFirstDefinedValue(
    responseSplitRemainingSplits || undefined,
    splitRemainingParam || undefined
  );
  const hasSplitResumeRemainingSplitValue =
    splitResumeRemainingSplitValue !== undefined &&
    splitResumeRemainingSplitValue !== null &&
    String(splitResumeRemainingSplitValue).trim() !== "";
  const splitResumeRemainingSplitCount = getSplitNumber(
    splitResumeRemainingSplitValue
  );
  const isFinalSplitPayment = Boolean(
    isResumingSplitPayment &&
    hasSplitResumeRemainingSplitValue &&
    splitResumeTotalSplitCount &&
    splitResumeRemainingSplitCount <= 1
  );
  const shouldUseRemainingSplitAmount = Boolean(
    isResumingSplitPayment &&
    !isSplitCodResumePayment &&
    (!hasSplitResumeRemainingSplitValue || isFinalSplitPayment)
  );
  const splitResumeRemainingAmount =
    splitResumeSummary.remainingAmount ||
    splitResumeAmountParam ||
    splitStoredRemainingAmount ||
    0;
  const splitResumeTotalAmount =
    splitResumeSummary.totalAmount ||
    splitResumeOriginalAmount ||
    checkoutAmount ||
    splitResumeRemainingAmount;
  const splitResumeCodRemainingAmount = isSplitCodResumePayment
    ? roundToDecimals(splitResumeRemainingAmount + splitCodChargeAmount, 2)
    : splitResumeRemainingAmount;
  const splitResumeCodTotalAmount = isSplitCodResumePayment
    ? roundToDecimals(splitResumeTotalAmount + splitCodChargeAmount, 2)
    : splitResumeTotalAmount;
  const splitMinTransactionBaseAmount =
    resolvedSplitPaymentConfig.minTransactionBaseAmount ||
    resolvedSplitPaymentConfig.min_transaction_base_amount ||
    rawCartTotalAmount;
  const splitResumeCodPaymentAmount = isSplitCodResumePayment
    ? getSplitMinimumTransactionAmount(
        resolvedSplitPaymentConfig,
        splitResumeTotalAmount || checkoutAmount
      ) || getSplitPaymentNumericAmount(checkoutSplitPaymentAmount)
    : 0;
  const shouldCollectSplitResumeAmount = Boolean(
    isResumingSplitPayment &&
    !isSplitCodResumePayment &&
    splitResumeRemainingSplitCount > 1
  );
  const isSplitResumePaymentBootstrapping = Boolean(
    isResumingSplitPayment &&
    (isSplitResumeOrderLoading || !hasSplitResumeOrderRequestCompleted)
  );
  const hasLoadedSplitResumeOrderData = Boolean(
    splitResumeOrderData?.order_id ||
    splitResumeOrderData?.shipments?.length ||
    splitResumeOrderData?.breakup_values?.length
  );
  const splitResumePaymentOptionsAmount = useMemo(() => {
    if (isSplitCodResumePayment && splitResumeCodPaymentAmount) {
      return splitResumeCodPaymentAmount;
    }

    if (hasLoadedSplitResumeOrderData) {
      return (
        splitResumeSummary.remainingAmount ||
        splitResumeAmountParam ||
        splitStoredRemainingAmount ||
        0
      );
    }

    return splitResumeAmountParam || splitStoredRemainingAmount || 0;
  }, [
    hasLoadedSplitResumeOrderData,
    isSplitCodResumePayment,
    splitResumeCodPaymentAmount,
    splitResumeAmountParam,
    splitResumeSummary.remainingAmount,
    splitStoredRemainingAmount,
  ]);
  const isSplitPaySelectedFromState = Boolean(
    canUseSplitPayment &&
    isSplitPayValue(splitPay) &&
    (isResumingSplitPayment ||
      splitPaymentState.selected ||
      splitPaymentSelectedRef.current)
  );
  const isFreshSplitCodAvailable = Boolean(
    !isResumingSplitPayment && resolvedSplitPaymentConfig.is_split_cod_available
  );
  const splitCodDisplayTotalAmount =
    displayedTotalAmount && splitCodChargeAmount && !displayedCodChargeAmount
      ? roundToDecimals(displayedTotalAmount + splitCodChargeAmount, 2)
      : displayedTotalAmount;
  const splitCodCheckoutAmount =
    isFreshSplitCodAvailable && splitCodDisplayTotalAmount
      ? splitCodDisplayTotalAmount
      : checkoutAmount;
  const isSplitCodPaymentActive = isSplitPayValue(
    checkoutSplitCodPaymentActive
  );
  const splitPaymentActionAmount = isSplitCodResumePayment
    ? splitResumeCodPaymentAmount
    : splitPaymentState.amount || checkoutSplitPaymentAmount;
  const isSplitPaymentAmountRequired = Boolean(
    shouldCollectSplitResumeAmount ||
    (!isResumingSplitPayment &&
      (isFreshSplitPaymentSelected || isSplitPaySelectedFromState))
  );
  const isSplitPaymentActionDisabled = Boolean(
    (isSplitCodResumePayment && !splitResumeCodPaymentAmount) ||
    (isSplitPaymentAmountRequired &&
      !hasSplitPaymentAmount(splitPaymentActionAmount))
  );
  const isSplitPaymentSelectedForCheckout = Boolean(
    isResumingSplitPayment ||
    isFreshSplitPaymentSelected ||
    isSplitPaySelectedFromState
  );
  const shouldDisableCheckoutStepActions = Boolean(
    !isResumingSplitPayment && isSplitPaymentSelectedForCheckout
  );
  const shouldDisableCouponActions = Boolean(
    shouldDisableCheckoutStepActions ||
      (!isResumingSplitPayment && isFreshSplitPaymentSelectedFromCustom) ||
      (!isResumingSplitPayment && isSplitPaymentSummaryVisible) ||
      (!isResumingSplitPayment && isSplitCodPaymentActive)
  );
  const setShowPaymentWithSplitGuard = useCallback(
    (flag) => {
      if (shouldDisableCheckoutStepActions && flag === false) {
        return;
      }

      setShowPayment(flag);
    },
    [shouldDisableCheckoutStepActions]
  );
  const setShowShipmentWithSplitGuard = useCallback(
    (flag) => {
      if (shouldDisableCheckoutStepActions) {
        return;
      }

      setShowShipment(flag);
    },
    [shouldDisableCheckoutStepActions]
  );
  const shouldUseSplitPaymentSummaryFallback = Boolean(
    isResumingSplitPayment ||
    isSplitPaySelectedFromState ||
    isFreshSplitPaymentSelected ||
    isFreshSplitPaymentSelectedFromCustom ||
    isSplitPaymentSummaryVisible
  );
  const splitPaymentSummaryTotalSplits =
    resolvedSplitPaymentConfig.totalSplits ||
    resolvedSplitPaymentConfig.splitCount ||
    resolvedSplitPaymentConfig.count ||
    (shouldUseSplitPaymentSummaryFallback ? splitStoredTotalSplits : 0);
  const splitPaymentSummaryRemainingSplits = Math.min(
    resolvedSplitPaymentConfig.remainingSplits ||
      resolvedSplitPaymentConfig.availableSplits ||
      splitPaymentSummaryTotalSplits,
    splitPaymentSummaryTotalSplits
  );
  const baseSplitPaymentSummaryPayments = (() => {
    if (isResumingSplitPayment) {
      return splitResumeSummary.payments;
    }

    if (resolvedSplitPaymentConfig.summaryPayments?.length) {
      return resolvedSplitPaymentConfig.summaryPayments;
    }

    return getSplitPaymentSummaryPayments(
      splitPaymentSummaryTotalSplits,
      splitPaymentSummaryRemainingSplits
    );
  })();
  const paymentMethodSplitPaymentConfig = isResumingSplitPayment
    ? {
        ...resolvedSplitPaymentConfig,
        amountPrefix: currencySymbol,
        availableSplits: isSplitCodResumePayment
          ? 2
          : splitResumeRemainingSplitCount,
        allowFullAmount: true,
        allowFullRemainingAmount: true,
        count: isSplitCodResumePayment ? 2 : splitResumeTotalSplitCount,
        checkboxDisabled: true,
        disableCheckbox: true,
        defaultAmount: (() => {
          if (isSplitCodResumePayment) {
            return splitResumeCodPaymentAmount;
          }

          return shouldCollectSplitResumeAmount
            ? checkoutSplitPaymentAmount
            : "";
        })(),
        defaultSelected:
          isSplitCodResumePayment || shouldCollectSplitResumeAmount,
        enabled: isSplitCodResumePayment || shouldCollectSplitResumeAmount,
        hideAmountInput: isSplitCodResumePayment,
        hide_amount_input: isSplitCodResumePayment,
        isLoading:
          isSplitResumePaymentBootstrapping || isPaymentOptionsRefreshing,
        isCheckboxDisabled: true,
        isResumeSplitPayment: true,
        is_resume_split_payment: true,
        shouldValidateSplitCouponFirst: Boolean(
          isSplitCodResumePayment || shouldCollectSplitResumeAmount
        ),
        should_validate_split_coupon_first: Boolean(
          isSplitCodResumePayment || shouldCollectSplitResumeAmount
        ),
        remainingAmount: splitResumeCodRemainingAmount,
        remaining_amount: splitResumeCodRemainingAmount,
        isSplitCodAvailable: isSplitCodResumePayment,
        is_split_cod_available: isSplitCodResumePayment,
        isSplitCodPaymentActive: isSplitCodResumePayment,
        minTransactionBaseAmount: splitMinTransactionBaseAmount,
        min_transaction_base_amount: splitMinTransactionBaseAmount,
        remainingSplits: isSplitCodResumePayment
          ? 2
          : splitResumeRemainingSplitCount,
        remaining_splits: isSplitCodResumePayment
          ? 2
          : splitResumeRemainingSplitCount,
        ...(isSplitCodResumePayment && splitResumeCodTotalAmount
          ? {
              splitCodTotalAmount: splitResumeCodTotalAmount,
              split_cod_total_amount: splitResumeCodTotalAmount,
            }
          : {}),
        splitCount: isSplitCodResumePayment ? 2 : splitResumeTotalSplitCount,
        totalAmount: splitResumeCodTotalAmount,
        total_amount: splitResumeCodTotalAmount,
        totalSplits: isSplitCodResumePayment ? 2 : splitResumeTotalSplitCount,
      }
    : {
        ...resolvedSplitPaymentConfig,
        ...(isFreshSplitCodAvailable
          ? {
              codCharges: splitCodChargeAmount,
              cod_charges: splitCodChargeAmount,
              ...(splitCodCheckoutAmount
                ? {
                    splitCodTotalAmount: splitCodCheckoutAmount,
                    split_cod_total_amount: splitCodCheckoutAmount,
                  }
                : {}),
            }
          : {}),
        ...(isFreshSplitCodAvailable && isSplitCodPaymentActive
          ? {
              availabilityLabel: getSplitPaymentAvailabilityLabel(2),
              availableSplits: 2,
              count: 2,
              remainingSplits: 2,
              splitCount: 2,
              totalSplits: 2,
            }
          : {}),
        enabled: isSplitCodPaymentActive
          ? false
          : resolvedSplitPaymentConfig.enabled,
        hideStoreCredit: Boolean(
          isFreshSplitPaymentSelected ||
          isSplitPaySelectedFromState ||
          isSplitCodPaymentActive
        ),
        isSplitCodPaymentActive,
        shouldValidateSplitCouponFirst: Boolean(
          isFreshSplitPaymentSelected ||
          isSplitPaySelectedFromState ||
          isFreshSplitPaymentSelectedFromCustom ||
          isSplitCodPaymentActive
        ),
        should_validate_split_coupon_first: Boolean(
          isFreshSplitPaymentSelected ||
          isSplitPaySelectedFromState ||
          isFreshSplitPaymentSelectedFromCustom ||
          isSplitCodPaymentActive
        ),
        minTransactionBaseAmount: rawCartTotalAmount,
        min_transaction_base_amount: rawCartTotalAmount,
      };
  const syncSplitPayPersistence = useCallback(
    (shouldPersistSplitPay) => {
      const isPersistedSplitCod =
        isSplitCodResumePayment ||
        (isFreshSplitCodAvailable && isSplitCodPaymentActive);
      const splitPaymentTotalCount = isPersistedSplitCod
        ? 2
        : resolvedSplitPaymentConfig.totalSplits ||
          resolvedSplitPaymentConfig.splitCount ||
          resolvedSplitPaymentConfig.count ||
          splitResumeTotalSplitCount ||
          0;

      if (
        persistedSplitPay.current !== shouldPersistSplitPay ||
        !shouldPersistSplitPay
      ) {
        persistedSplitPay.current = shouldPersistSplitPay;
        fpi.custom.setValue("splitPay", shouldPersistSplitPay);
      }

      if (shouldPersistSplitPay) {
        const persistedOrderId =
          checkoutSplitPaymentOrderId ||
          splitPaymentOrderRequest.current.orderId ||
          (isResumingSplitPayment ? splitOrderIdParam : storedSplitOrderId);
        const splitCodEnteredAmount = isFreshSplitCodAvailable
          ? getSplitPaymentNumericAmount(
              splitPaymentState.amount || checkoutSplitPaymentAmount
            )
          : 0;
        const splitCodRemainingAmount =
          isFreshSplitCodAvailable &&
          isSplitCodPaymentActive &&
          splitCodEnteredAmount > 0 &&
          splitCodCheckoutAmount > 0
            ? roundToDecimals(
                Math.max(splitCodCheckoutAmount - splitCodEnteredAmount, 0),
                2
              )
            : checkoutAmount;

        setSplitPaySessionStorage(true, splitPaymentTotalCount, {
          addressId: address_id,
          billingAddressId: billing_address_id || address_id,
          cartItemCount,
          cartId: cart_id,
          checkoutId: currentSplitCheckoutId,
          orderId: persistedOrderId,
          remainingAmount: isResumingSplitPayment
            ? splitResumeCodRemainingAmount ||
              resolvedSplitPaymentConfig.remainingAmount
            : splitCodRemainingAmount,
          isSplitCod: isPersistedSplitCod,
          totalAmount: isResumingSplitPayment
            ? splitResumeCodTotalAmount
            : splitCodCheckoutAmount,
        });
      } else {
        setSplitPaySessionStorage(false);
      }
    },
    [
      fpi,
      address_id,
      billing_address_id,
      cart_id,
      cartItemCount,
      checkoutAmount,
      checkoutSplitPaymentOrderId,
      currentSplitCheckoutId,
      isFreshSplitCodAvailable,
      isSplitCodResumePayment,
      isSplitCodPaymentActive,
      resolvedSplitPaymentConfig.count,
      resolvedSplitPaymentConfig.remainingAmount,
      resolvedSplitPaymentConfig.splitCount,
      resolvedSplitPaymentConfig.totalSplits,
      isResumingSplitPayment,
      splitCodCheckoutAmount,
      splitOrderIdParam,
      splitPaymentState.amount,
      splitResumeCodRemainingAmount,
      splitResumeCodTotalAmount,
      splitResumeTotalSplitCount,
      storedSplitOrderId,
    ]
  );
  const getCurrentSplitPaymentOrderId = useCallback(
    () =>
      checkoutSplitPaymentOrderId ||
      (isResumingSplitPayment ? splitOrderIdParam : "") ||
      storedSplitOrderId ||
      splitPaymentOrderRequest.current.orderId ||
      "",
    [
      checkoutSplitPaymentOrderId,
      isResumingSplitPayment,
      splitOrderIdParam,
      storedSplitOrderId,
    ]
  );
  const ensureSplitPaymentOrderId = useCallback(
    async ({
      allowCreate = true,
      amount,
      forceCreate = false,
      splitPaymentConfig,
    } = {}) => {
      const existingOrderId = forceCreate
        ? ""
        : getCurrentSplitPaymentOrderId();

      if (existingOrderId) {
        return existingOrderId;
      }

      if (!forceCreate && splitPaymentOrderPromise.current) {
        return splitPaymentOrderPromise.current;
      }

      if (!allowCreate) {
        return "";
      }

      if (!payment?.createSplitOrder) {
        return "";
      }

      splitPaymentOrderPromise.current = payment
        .createSplitOrder({
          amount,
          splitPaymentConfig,
        })
        .then((splitPaymentOrder) => {
          const orderId = splitPaymentOrder?.orderId || "";

          if (orderId) {
            splitPaymentOrderRequest.current = {
              amount: amount || "",
              orderId,
            };
            fpi.custom.setValue("checkoutSplitPaymentOrderId", orderId);
          }

          return orderId;
        })
        .finally(() => {
          splitPaymentOrderPromise.current = null;
        });

      return splitPaymentOrderPromise.current;
    },
    [fpi, getCurrentSplitPaymentOrderId, payment]
  );
  useEffect(() => {
    if (!isResumingSplitPayment) {
      return;
    }

    setIsPaymentOptionsRefreshing(false);
    setIsLoading(false);
  }, [isResumingSplitPayment, setIsLoading]);

  useEffect(() => {
    if (!isResumingSplitPayment && hasSplitPaymentOptionsError) {
      setHasSplitPaymentOptionsError(false);
    }
  }, [hasSplitPaymentOptionsError, isResumingSplitPayment]);

  const paymentWithSplitHandlers = useMemo(
    () => ({
      ...payment,
      arePaymentOptionsReady,
      hidePaymentContentOnError: hasSplitPaymentOptionsError,
      isLoading: isResumingSplitPayment ? false : payment?.isLoading,
      isPaymentDisabled: isSplitPaymentActionDisabled,
      isPaymentOptionsRefreshing:
        isPaymentOptionsRefreshing || isSplitResumePaymentBootstrapping,
      splitPaymentConfig: resolvedSplitPaymentConfig,
      getTotalValue: () => {
        if (isResumingSplitPayment) {
          return (
            splitResumePaymentOptionsAmount ||
            splitResumeRemainingAmount ||
            checkoutAmount ||
            payment?.getTotalValue?.()
          );
        }

        return payment?.getTotalValue?.();
      },
      getPayNowValue: () => {
        const splitAmount = isResumingSplitPayment
          ? splitPaymentState.amount || checkoutSplitPaymentAmount
          : splitPaymentState.amount || checkoutSplitPaymentAmount;

        if (isResumingSplitPayment && !shouldCollectSplitResumeAmount) {
          return splitResumePaymentOptionsAmount;
        }

        if (shouldCollectSplitResumeAmount) {
          return hasSplitPaymentAmount(splitAmount)
            ? getSplitPaymentNumericAmount(splitAmount)
            : "";
        }

        if (isSplitPaymentSelectedForCheckout) {
          return hasSplitPaymentAmount(splitAmount)
            ? getSplitPaymentNumericAmount(splitAmount)
            : "";
        }

        return payment?.getTotalValue?.();
      },
      onSplitPaymentChange: (isSelected, options = {}) => {
        if (isResumingSplitPayment) {
          setIsSplitPaymentSummaryVisible(true);
          setSplitPaymentState((currentState) => ({
            ...currentState,
            selected: true,
          }));
          fpi.custom.setValue("checkoutSplitPaymentSelected", true);
          fpi.custom.setValue("splitPay", true);
          return;
        }

        const optionSplitAmount =
          options?.splitPaymentAmount ?? options?.amount ?? "";
        const nextAmount = isSelected
          ? optionSplitAmount || splitPaymentState.amount
          : "";
        const freshPaymentOptionsAmount = getSplitPaymentNumericAmount(
          options?.paymentOptionsAmount
        );
        const isSplitPaymentConfigEnabled =
          resolvedSplitPaymentConfig.enabled || shouldCollectSplitResumeAmount;
        const shouldIncludeCreditNote = Boolean(
          options?.includeCreditNote ||
          options?.include_credit_note ||
          resolvedSplitPaymentConfig.isCreditNoteApplied ||
          resolvedSplitPaymentConfig.is_credit_note_applied
        );
        const splitPaymentConfigForOrder = shouldIncludeCreditNote
          ? {
              ...resolvedSplitPaymentConfig,
              isCreditNoteApplied: true,
              is_credit_note_applied: true,
              ...(options?.creditNoteAmount
                ? { creditNoteAmount: options.creditNoteAmount }
                : {}),
              ...(options?.credit_note_amount
                ? { credit_note_amount: options.credit_note_amount }
                : {}),
            }
          : resolvedSplitPaymentConfig;

        splitPaymentStarted.current = isSelected;
        splitPaymentSelectedRef.current = isSelected;
        setIsSplitPaymentSummaryVisible(isSelected);
        setSplitPaymentState({
          amount: nextAmount,
          selected: isSelected,
        });
        fpi.custom.setValue("checkoutSplitPaymentSelected", isSelected);
        fpi.custom.setValue("checkoutSplitPaymentAmount", nextAmount);
        fpi.custom.setValue("checkoutSplitCodPaymentActive", false);
        if (!isSelected) {
          setIsSplitCreditNoteOrderCreated(false);
          splitPaymentOrderCreationPending.current = false;
          splitPaymentRequiresFreshOrder.current = false;
          syncSplitPayPersistence(false);
          splitPaymentOrderRequest.current = {
            amount: "",
            orderId: splitPaymentOrderRequest.current.orderId,
          };
          splitPaymentRoutesOrderId.current = "";

          if (showPayment && checkoutAmount) {
            showPaymentOptions(checkoutAmount, false, {
              keepSplitPaymentVisible: true,
            });
          }
        } else if (isSplitPaymentConfigEnabled) {
          if (shouldIncludeCreditNote) {
            splitPaymentRequiresFreshOrder.current = true;
            splitPaymentOrderRequest.current = {
              amount: nextAmount,
              orderId: "",
            };
            splitPaymentRoutesOrderId.current = "";
            fpi.custom.setValue("checkoutSplitPaymentOrderId", "");
            clearSplitPaymentSessionStorage();
          }

          let existingOrderId = "";

          if (!shouldIncludeCreditNote && !hasStaleSplitPaymentOrderContext) {
            existingOrderId =
              checkoutSplitPaymentOrderId ||
              (isResumingSplitPayment ? splitOrderIdParam : "") ||
              storedSplitOrderId ||
              splitPaymentOrderRequest.current.orderId;
          }

          if (existingOrderId) {
            splitPaymentRequiresFreshOrder.current = false;
            splitPaymentOrderRequest.current = {
              amount: nextAmount,
              orderId: existingOrderId,
            };
            fpi.custom.setValue("checkoutSplitPaymentOrderId", existingOrderId);
            syncSplitPayPersistence(true);

            const paymentOptionsAmount = isResumingSplitPayment
              ? splitResumePaymentOptionsAmount
              : freshPaymentOptionsAmount ||
                totalPrice ||
                checkoutAmountRef.current ||
                checkoutAmount;
            const requestKey = getSplitPaymentRoutesRequestKey(
              existingOrderId,
              paymentOptionsAmount
            );

            if (
              paymentOptionsAmount &&
              splitPaymentRoutesOrderId.current !== requestKey
            ) {
              splitPaymentRoutesOrderId.current = requestKey;
              showPaymentOptions(paymentOptionsAmount, true, {
                keepSplitPaymentVisible: true,
                orderId: existingOrderId,
              });
            }
          } else {
            (async () => {
              splitPaymentOrderCreationPending.current = true;
              let orderId = "";

              try {
                orderId = await ensureSplitPaymentOrderId({
                  amount: nextAmount,
                  forceCreate: shouldIncludeCreditNote,
                  splitPaymentConfig: splitPaymentConfigForOrder,
                });

                if (!orderId) {
                  return;
                }

                splitPaymentRequiresFreshOrder.current = false;
                if (shouldIncludeCreditNote) {
                  setIsSplitCreditNoteOrderCreated(true);
                }
                splitPaymentOrderRequest.current = {
                  amount: nextAmount,
                  orderId,
                };
                fpi.custom.setValue("checkoutSplitPaymentOrderId", orderId);
                syncSplitPayPersistence(true);

                const paymentOptionsAmount = isResumingSplitPayment
                  ? splitResumePaymentOptionsAmount
                  : freshPaymentOptionsAmount ||
                    totalPrice ||
                    checkoutAmountRef.current ||
                    checkoutAmount;
                const requestKey = getSplitPaymentRoutesRequestKey(
                  orderId,
                  paymentOptionsAmount
                );

                if (paymentOptionsAmount) {
                  splitPaymentRoutesOrderId.current = requestKey;
                  showPaymentOptions(paymentOptionsAmount, true, {
                    keepSplitPaymentVisible: true,
                    orderId,
                  });
                }
              } finally {
                splitPaymentOrderCreationPending.current = false;
              }
            })();
          }
        }

        payment?.onSplitPaymentChange?.(isSelected, options);
      },
      onSplitPaymentAmountChange: (amount) => {
        const isSplitPaymentSelected =
          isResumingSplitPayment || isSplitPaymentSelectedForCheckout;
        const hasAmount = hasSplitPaymentAmount(amount);
        const shouldRestoreFreshSplitSelection = Boolean(
          !isResumingSplitPayment &&
          resolvedSplitPaymentConfig.enabled &&
          hasAmount
        );
        const isSplitPaymentConfigEnabled =
          resolvedSplitPaymentConfig.enabled || shouldCollectSplitResumeAmount;
        const orderIdForAmountChange =
          checkoutSplitPaymentOrderId ||
          (isResumingSplitPayment ? splitOrderIdParam : "") ||
          storedSplitOrderId ||
          splitPaymentOrderRequest.current.orderId;
        const shouldPersistSplitPay = Boolean(
          isSplitPaymentConfigEnabled &&
          (isSplitPaymentSelected || shouldRestoreFreshSplitSelection) &&
          hasAmount &&
          !splitPaymentOrderCreationPending.current &&
          !splitPaymentRequiresFreshOrder.current &&
          (isResumingSplitPayment || orderIdForAmountChange)
        );

        if (shouldRestoreFreshSplitSelection) {
          splitPaymentSelectedRef.current = true;
          setIsSplitPaymentSummaryVisible(true);
          fpi.custom.setValue("checkoutSplitPaymentSelected", true);
        }
        setSplitPaymentState((currentState) => ({
          ...currentState,
          amount,
          selected:
            currentState.selected ||
            splitPaymentSelectedRef.current ||
            shouldRestoreFreshSplitSelection,
        }));
        fpi.custom.setValue("checkoutSplitPaymentAmount", amount);
        if (!isResumingSplitPayment) {
          fpi.custom.setValue("checkoutSplitCodPaymentActive", false);
        }
        syncSplitPayPersistence(shouldPersistSplitPay);
        splitPaymentOrderRequest.current = {
          amount,
          orderId: orderIdForAmountChange,
        };

        payment?.onSplitPaymentAmountChange?.(amount);
      },
      onSplitPaymentAmountBlur: async (amount) => {
        const splitAmount =
          amount || splitPaymentState.amount || checkoutSplitPaymentAmount;

        const orderId =
          checkoutSplitPaymentOrderId ||
          (isResumingSplitPayment ? splitOrderIdParam : "") ||
          storedSplitOrderId ||
          splitPaymentOrderRequest.current.orderId;

        if (!orderId) {
          return;
        }

        splitPaymentOrderRequest.current = {
          amount: splitAmount,
          orderId,
        };
      },
      onSplitCodContinue: async (amount) => {
        if (isResumingSplitPayment) {
          return;
        }

        const splitAmount =
          amount || splitPaymentState.amount || checkoutSplitPaymentAmount;
        const isSplitCodContinueFlow = Boolean(
          isFreshSplitCodAvailable && !isSplitCodPaymentActive
        );
        const isSplitPaymentConfigEnabled =
          resolvedSplitPaymentConfig.enabled || isSplitCodContinueFlow;

        if (
          !isSplitPaymentConfigEnabled ||
          !isSplitCodContinueFlow ||
          !hasSplitPaymentAmount(splitAmount)
        ) {
          return;
        }

        splitPaymentRoutesOrderId.current = "";
        splitPaymentOrderRequest.current = {
          amount: splitAmount,
          orderId: "",
        };
        fpi.custom.setValue("checkoutSplitPaymentOrderId", "");

        splitPaymentSelectedRef.current = true;
        splitPaymentStarted.current = true;
        setSplitPaymentState({
          amount: splitAmount,
          selected: true,
        });
        fpi.custom.setValue("checkoutSplitPaymentSelected", true);
        fpi.custom.setValue("checkoutSplitPaymentAmount", splitAmount);

        const splitCodRemainingAmount = roundToDecimals(
          Math.max(
            splitCodCheckoutAmount - getSplitPaymentNumericAmount(splitAmount),
            0
          ),
          2
        );
        setIsSplitPaymentSummaryVisible(true);
        fpi.custom.setValue(
          "checkoutSplitPaymentRemainingAmount",
          splitCodRemainingAmount
        );
        fpi.custom.setValue("checkoutSplitCodPaymentActive", true);
        payment?.setSelectedTab?.("");
        persistedSplitPay.current = true;
        fpi.custom.setValue("splitPay", true);
        setSplitPaySessionStorage(true, 2, {
          addressId: address_id || customValues?.selectedAddress?.id,
          billingAddressId:
            billing_address_id ||
            address_id ||
            customValues?.selectedAddress?.id,
          cartItemCount,
          cartId: cart_id || cartData?.id,
          checkoutId: currentSplitCheckoutId,
          isSplitCod: true,
          orderId: "",
          remainingAmount: splitCodRemainingAmount,
          totalAmount: splitCodCheckoutAmount,
        });
        setOptionalSessionValue(
          SPLIT_REMAINING_AMOUNT_STORAGE_KEY,
          splitCodRemainingAmount
        );

        const paymentOptionsAmount = getSplitPaymentNumericAmount(splitAmount);

        if (!paymentOptionsAmount) {
          return;
        }

        setIsPaymentOptionsRefreshing(true);

        let orderId = "";

        try {
          orderId = await ensureSplitPaymentOrderId({
            amount: splitAmount,
            forceCreate: true,
            splitPaymentConfig: {
              ...resolvedSplitPaymentConfig,
              addressId: address_id,
              address_id,
              billingAddressId: billing_address_id || address_id,
              billing_address_id: billing_address_id || address_id,
              cartId: cart_id || cartData?.id,
              cart_id: cart_id || cartData?.id,
              isSplitCodOrder: true,
              is_split_cod_order: true,
            },
          });
        } catch (error) {
          setIsPaymentOptionsRefreshing(false);
          throw error;
        }

        if (!orderId) {
          setIsPaymentOptionsRefreshing(false);
          return;
        }

        splitPaymentOrderRequest.current = {
          amount: splitAmount,
          orderId,
        };
        fpi.custom.setValue("checkoutSplitPaymentOrderId", orderId);
        setSplitPaySessionStorage(true, 2, {
          addressId: address_id || customValues?.selectedAddress?.id,
          billingAddressId:
            billing_address_id ||
            address_id ||
            customValues?.selectedAddress?.id,
          cartItemCount,
          cartId: cart_id || cartData?.id,
          checkoutId: currentSplitCheckoutId,
          isSplitCod: true,
          orderId,
          remainingAmount: splitCodRemainingAmount,
          totalAmount: splitCodCheckoutAmount,
        });

        const requestKey = getSplitPaymentRoutesRequestKey(
          orderId,
          paymentOptionsAmount
        );

        if (splitPaymentRoutesOrderId.current === requestKey) {
          setIsPaymentOptionsRefreshing(false);
          return;
        }

        splitPaymentRoutesOrderId.current = requestKey;
        showPaymentOptions(paymentOptionsAmount, true, {
          keepSplitPaymentVisible: true,
          orderId,
        });
      },
      onSplitCodBack: () => {
        if (isResumingSplitPayment) {
          return;
        }

        const splitAmount =
          splitPaymentState.amount || checkoutSplitPaymentAmount;
        const orderId =
          checkoutSplitPaymentOrderId ||
          storedSplitOrderId ||
          splitPaymentOrderRequest.current.orderId;

        fpi.custom.setValue("checkoutSplitCodPaymentActive", false);
        splitPaymentSelectedRef.current = false;
        setSplitPaymentState({
          amount: splitAmount,
          selected: false,
        });
        fpi.custom.setValue("checkoutSplitPaymentSelected", false);
        fpi.custom.setValue("splitPay", false);
        persistedSplitPay.current = false;
        setIsSplitPaymentSummaryVisible(false);

        if (!checkoutAmount) {
          return;
        }

        const requestKey = getSplitPaymentRoutesRequestKey(
          orderId || "split-cod-back",
          checkoutAmount
        );

        if (splitPaymentRoutesOrderId.current === requestKey) {
          return;
        }

        splitPaymentRoutesOrderId.current = requestKey;
        showPaymentOptions(checkoutAmount, false, {
          keepSplitPaymentVisible: true,
          ...(orderId ? { orderId } : {}),
        });
      },
    }),
    [
      address_id,
      billing_address_id,
      cart_id,
      cartItemCount,
      checkoutAmount,
      checkoutSplitPaymentAmount,
      checkoutSplitPaymentOrderId,
      currentSplitCheckoutId,
      ensureSplitPaymentOrderId,
      fpi,
      hasStaleSplitPaymentOrderContext,
      isResumingSplitPayment,
      hasSplitPaymentOptionsError,
      isPaymentOptionsRefreshing,
      arePaymentOptionsReady,
      isSplitResumePaymentBootstrapping,
      isFreshSplitCodAvailable,
      isSplitCodPaymentActive,
      isSplitPaymentActionDisabled,
      isSplitPaymentSelectedForCheckout,
      payment,
      resolvedSplitPaymentConfig,
      shouldCollectSplitResumeAmount,
      showPayment,
      splitCodCheckoutAmount,
      syncSplitPayPersistence,
      splitOrderIdParam,
      splitPaymentState.amount,
      splitPaymentState.selected,
      splitResumePaymentOptionsAmount,
      splitResumeRemainingAmount,
      storedSplitOrderId,
      totalPrice,
    ]
  );
  const displayedSplitPaymentState = useMemo(
    () => ({
      amount: splitPaymentState.amount || checkoutSplitPaymentAmount || "",
      selected: Boolean(
        splitPaymentState.selected ||
        splitPaymentSelectedRef.current ||
        isSplitPaySelectedFromState ||
        isResumingSplitPayment
      ),
    }),
    [
      checkoutSplitPaymentAmount,
      isResumingSplitPayment,
      isSplitPaySelectedFromState,
      splitPaymentState,
    ]
  );
  const ongoingSplitPaymentAmount = isFinalSplitPayment
    ? splitResumeRemainingAmount
    : displayedSplitPaymentState.amount;
  const mappedSplitPaymentSummaryPayments = useMemo(() => {
    if (isFreshSplitCodAvailable && isSplitCodPaymentActive) {
      return getSplitCodSummaryPayments({
        amount: ongoingSplitPaymentAmount,
        totalAmount: splitCodCheckoutAmount,
      });
    }

    return mapOngoingSplitPaymentAmount(
      baseSplitPaymentSummaryPayments,
      ongoingSplitPaymentAmount
    );
  }, [
    baseSplitPaymentSummaryPayments,
    isFreshSplitCodAvailable,
    isSplitCodPaymentActive,
    ongoingSplitPaymentAmount,
    splitCodCheckoutAmount,
  ]);
  let splitPaymentSummaryConfig = resolvedSplitPaymentConfig;

  if (
    isFreshSplitCodAvailable &&
    isSplitCodPaymentActive &&
    shouldUseSplitPaymentSummaryFallback
  ) {
    splitPaymentSummaryConfig = {
      ...resolvedSplitPaymentConfig,
      activePaymentIndex: 0,
      availableSplits: 2,
      count: 2,
      enabled: true,
      remainingSplits: 2,
      splitCount: 2,
      summaryPayments: mappedSplitPaymentSummaryPayments,
      totalSplits: 2,
    };
  } else if (isResumingSplitPayment && splitResumeSummary.payments.length) {
    const resumeSummarySplitCount = Math.max(
      splitResumeTotalSplitCount,
      splitResumeSummary.payments.length,
      mappedSplitPaymentSummaryPayments.length
    );

    splitPaymentSummaryConfig = {
      ...resolvedSplitPaymentConfig,
      activePaymentIndex:
        splitResumeActivePaymentIndex >= 0 ? splitResumeActivePaymentIndex : 0,
      enabled: true,
      splitCount: resumeSummarySplitCount,
      summaryPayments: mappedSplitPaymentSummaryPayments,
      totalSplits: resumeSummarySplitCount,
    };
  } else if (
    shouldUseSplitPaymentSummaryFallback &&
    splitPaymentSummaryTotalSplits
  ) {
    splitPaymentSummaryConfig = {
      ...resolvedSplitPaymentConfig,
      availableSplits: splitPaymentSummaryRemainingSplits,
      count: splitPaymentSummaryTotalSplits,
      enabled: true,
      remainingSplits: splitPaymentSummaryRemainingSplits,
      splitCount: splitPaymentSummaryTotalSplits,
      summaryPayments: mappedSplitPaymentSummaryPayments,
      totalSplits: splitPaymentSummaryTotalSplits,
    };
  }
  const splitPaymentSummaryAmount =
    ongoingSplitPaymentAmount ||
    (isFinalSplitPayment ? splitResumeRemainingAmount : "");
  const shouldShowSplitPaymentSummary =
    isResumingSplitPayment ||
    isSplitPaySelectedFromState ||
    isFreshSplitPaymentSelected ||
    isFreshSplitPaymentSelectedFromCustom ||
    isSplitPaymentSummaryVisible;
  const displayedSplitPaymentSummaryConfig = useMemo(
    () => ({
      ...splitPaymentSummaryConfig,
      enabled: shouldShowSplitPaymentSummary,
    }),
    [shouldShowSplitPaymentSummary, splitPaymentSummaryConfig]
  );

  useEffect(() => {
    if (!isResumingSplitPayment) {
      return;
    }

    const resumeSplitAmount = isSplitCodResumePayment
      ? splitResumePaymentOptionsAmount || ""
      : checkoutSplitPaymentAmount || "";

    setIsSplitPaymentSummaryVisible(true);
    setSplitPaymentState({
      amount: resumeSplitAmount,
      selected: true,
    });
  }, [
    checkoutSplitPaymentAmount,
    isResumingSplitPayment,
    isSplitCodResumePayment,
    splitResumePaymentOptionsAmount,
  ]);

  useEffect(() => {
    if (!isResumingSplitPayment || !splitOrderIdParam) {
      return;
    }

    const resumeSetupKey = [
      splitOrderIdParam,
      splitResumeCodRemainingAmount,
      splitResumePaymentOptionsAmount,
      isSplitCodResumePayment,
      isFinalSplitPayment,
      shouldUseRemainingSplitAmount,
    ].join(":");

    if (splitResumeSetupKey.current === resumeSetupKey) {
      return;
    }

    const resumeSplitAmount = isSplitCodResumePayment
      ? String(splitResumePaymentOptionsAmount || "")
      : checkoutSplitPaymentAmount || splitPaymentState.amount || "";

    splitResumeSetupKey.current = resumeSetupKey;
    splitPaymentOrderRequest.current = {
      amount: resumeSplitAmount,
      orderId: splitOrderIdParam,
    };
    splitPaymentStarted.current = true;
    fpi.custom.setValue("splitPay", true);
    fpi.custom.setValue("checkoutSplitPaymentSelected", true);
    fpi.custom.setValue("checkoutSplitPaymentOrderId", splitOrderIdParam);
    fpi.custom.setValue(
      "checkoutSplitCodPaymentActive",
      isSplitCodResumePayment
    );
    fpi.custom.setValue(
      "checkoutSplitPaymentRemainingAmount",
      splitResumeCodRemainingAmount
    );
    fpi.custom.setValue(
      "checkoutSplitPaymentUseRemainingAmount",
      shouldUseRemainingSplitAmount
    );
    if (isSplitCodResumePayment && resumeSplitAmount) {
      fpi.custom.setValue("checkoutSplitPaymentAmount", resumeSplitAmount);
      setSplitPaymentState((currentState) => ({
        ...currentState,
        amount: resumeSplitAmount,
        selected: true,
      }));
    } else if (isFinalSplitPayment) {
      fpi.custom.setValue("checkoutSplitPaymentAmount", "");
      setSplitPaymentState((currentState) => ({
        ...currentState,
        amount: "",
        selected: true,
      }));
    }
    syncSplitPayPersistence(true);
  }, [
    checkoutSplitPaymentAmount,
    fpi,
    isFinalSplitPayment,
    isResumingSplitPayment,
    isSplitCodResumePayment,
    shouldUseRemainingSplitAmount,
    splitOrderIdParam,
    splitPaymentState.amount,
    splitResumeAmountParam,
    splitResumeCodRemainingAmount,
    splitResumePaymentOptionsAmount,
    splitResumeSummary.remainingAmount,
    syncSplitPayPersistence,
  ]);

  useEffect(() => {
    if (
      !resolvedSplitPaymentConfig.enabled ||
      !displayedSplitPaymentState.selected ||
      splitPaymentOrderCreationPending.current ||
      splitPaymentRequiresFreshOrder.current ||
      (!isResumingSplitPayment && !getCurrentSplitPaymentOrderId())
    ) {
      return;
    }

    syncSplitPayPersistence(true);
  }, [
    displayedSplitPaymentState.selected,
    getCurrentSplitPaymentOrderId,
    isResumingSplitPayment,
    resolvedSplitPaymentConfig.enabled,
    resolvedSplitPaymentConfig.totalSplits,
    syncSplitPayPersistence,
  ]);

  useEffect(() => {
    splitPaymentSelectedRef.current = displayedSplitPaymentState.selected;
  }, [displayedSplitPaymentState.selected]);

  useEffect(() => {
    if (
      isResumingSplitPayment ||
      (canUseSplitPayment && splitPaymentStarted.current) ||
      resolvedSplitPaymentConfig.enabled ||
      !displayedSplitPaymentState.selected
    ) {
      return;
    }

    setSplitPaymentState({
      amount: "",
      selected: false,
    });
    fpi.custom.setValue("checkoutSplitPaymentSelected", false);
    fpi.custom.setValue("checkoutSplitPaymentAmount", "");
    fpi.custom.setValue("checkoutSplitCodPaymentActive", false);
    syncSplitPayPersistence(false);
  }, [
    displayedSplitPaymentState.selected,
    canUseSplitPayment,
    isResumingSplitPayment,
    fpi,
    resolvedSplitPaymentConfig.enabled,
    syncSplitPayPersistence,
  ]);

  // Keep refs in sync with state
  useEffect(() => {
    currentStepIdxRef.current = currentStepIdx;
  }, [currentStepIdx]);

  useEffect(() => {
    checkoutAmountRef.current = checkoutAmount;
  }, [checkoutAmount]);

  useEffect(() => {
    if (!isResumingSplitPayment || !splitOrderIdParam) {
      setSplitResumeOrderData(null);
      setIsSplitResumeOrderLoading(false);
      setHasSplitResumeOrderRequestCompleted(false);
      return;
    }

    let isMounted = true;
    setIsSplitResumeOrderLoading(true);
    setHasSplitResumeOrderRequestCompleted(false);

    fpi
      .executeGQL(ORDER_BY_ID, { orderId: splitOrderIdParam })
      .then((res) => {
        if (!isMounted) {
          return;
        }
        setSplitResumeOrderData(res?.data?.order || null);
      })
      .catch((error) => {
        console.error("Error fetching split resume order:", error);
        if (isMounted) {
          setSplitResumeOrderData(null);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsSplitResumeOrderLoading(false);
          setHasSplitResumeOrderRequestCompleted(true);
        }
      });

    return () => {
      isMounted = false;
    };
  }, [fpi, isResumingSplitPayment, splitOrderIdParam]);

  useEffect(() => {
    if (
      !isResumingSplitPayment ||
      !splitResumeSummary.remainingAmount ||
      checkoutAmount === splitResumeSummary.remainingAmount
    ) {
      return;
    }

    setLatestCheckoutAmount(splitResumeSummary.remainingAmount);
  }, [
    checkoutAmount,
    isResumingSplitPayment,
    splitResumeSummary.remainingAmount,
    setLatestCheckoutAmount,
  ]);

  useEffect(() => {
    navigateRef.current = navigate;
  }, [navigate]);

  useEffect(() => {
    if (lastCurrentStepIdx.current !== currentStepIdx) {
      pendingCurrentStepSync.current = currentStepIdx;
      lastCurrentStepIdx.current = currentStepIdx;
    }
    fpi.custom.setValue("currentStep", currentStepIdx);
  }, [currentStepIdx]);

  useEffect(() => {
    if (isResumingSplitPayment) {
      if (currentStepIdx !== 2) {
        setCurrentStepIdx(2);
      }
      if (showShipment) {
        setShowShipment(false);
      }
      if (!showPayment) {
        setShowPayment(true);
      }
      return;
    }

    if (pendingCurrentStepSync.current !== null) {
      if (currentStep === pendingCurrentStepSync.current) {
        pendingCurrentStepSync.current = null;
      } else {
        return;
      }
    }

    if (currentStep !== null && currentStep !== currentStepIdx) {
      setCurrentStepIdx(currentStep);
      setShowShipment(currentStep === 1);
      setShowPayment(currentStep === 2);
    }
  }, [
    currentStep,
    currentStepIdx,
    isResumingSplitPayment,
    showPayment,
    showShipment,
  ]);

  // Handle browser back button navigation
  useEffect(() => {
    // Safety check for SSR
    if (typeof window === "undefined") {
      return;
    }

    let timeoutId = null;

    const handlePopState = (event) => {
      // Only handle if we're not already handling a browser back navigation
      if (isHandlingBrowserBack.current) {
        return;
      }

      const currentStep = currentStepIdxRef.current;

      if (isResumingSplitPayment) {
        setCurrentStepIdx(2);
        setShowShipment(false);
        setShowPayment(true);
        previousStepIdx.current = 2;
        return;
      }

      // If we're on step 0, check if we're navigating to another checkout URL
      // If so, navigate away to cart page instead
      if (currentStep === 0) {
        // Check if the current URL is still a checkout URL
        // If it is, it means we're just changing parameters, not leaving checkout
        // In that case, navigate to cart page
        try {
          const currentPath = window.location.pathname;
          const isStillOnCheckout = currentPath.includes("/checkout");

          if (isStillOnCheckout && navigateRef.current) {
            // Still on checkout page (just different params) - navigate to cart
            // Use React Router navigate with replace to avoid full page reload
            navigateRef.current("/cart/bag", { replace: true });
          }
        } catch (error) {
          console.error(
            "Error handling browser back navigation on step 0:",
            error
          );
        }
        return;
      }

      // If we're on step 1 or 2, navigate to previous step
      const previousStep = currentStep - 1;
      if (previousStep >= 0) {
        isHandlingBrowserBack.current = true;

        try {
          switch (previousStep) {
            case 0:
              setCurrentStepIdx(0);
              setShowShipment(false);
              setShowPayment(false);
              previousStepIdx.current = 0;
              break;

            case 1:
              setCurrentStepIdx(1);
              setShowShipment(true);
              setShowPayment(false);
              previousStepIdx.current = 1;
              break;

            case 2:
              setCurrentStepIdx(2);
              setShowShipment(false);
              setShowPayment(true);
              previousStepIdx.current = 2;
              break;

            default:
              break;
          }

          // Reset flag after state updates
          timeoutId = setTimeout(() => {
            isHandlingBrowserBack.current = false;
            timeoutId = null;
          }, 100);
        } catch (error) {
          console.error("Error handling browser back navigation:", error);
          isHandlingBrowserBack.current = false;
        }
      }
    };

    window.addEventListener("popstate", handlePopState);

    return () => {
      window.removeEventListener("popstate", handlePopState);
      if (timeoutId) {
        clearTimeout(timeoutId);
      }
    };
  }, [isResumingSplitPayment]);

  const priceFormatCurrencySymbol = (symbol, price) => {
    const hasAlphabeticCurrency = /^[A-Za-z]+$/.test(symbol);

    const formattedValue = hasAlphabeticCurrency
      ? `${symbol} ${price}`
      : `${symbol}${price}`;

    return formattedValue;
  };

  useEffect(() => {
    // Update URL cart ID only for non-buy_now flows
    const currentCartId = searchParams.get("id");
    const isBuyNowFlow = buy_now === "true";

    if (
      cartData?.id &&
      cartData.id !== currentCartId &&
      cartData.id !== "None" &&
      !isBuyNowFlow
    ) {
      const newParams = new URLSearchParams(searchParams);
      newParams.set("id", cartData?.id);
      setSearchParams(newParams, { replace: true });
    }
  }, [cartData?.id, searchParams, setSearchParams, buy_now]);

  async function showPaymentOptions(
    amount,
    displaySplit = false,
    options = {}
  ) {
    const {
      allowResumePaymentOptionsFetch = false,
      keepSplitPaymentVisible = false,
      orderId = "",
      retryOnOrderIdError = true,
      suppressLoading = false,
      forceRefresh = false,
    } = options;
    // forceRefresh only bypasses the duplicate-request check below; it must not
    // fetch payment options for a cart that is still loading or invalid.
    if (
      !isResumingSplitPayment &&
      (address.addressUpdatePending?.current ||
        isShipmentLoading ||
        isCartValid === false)
    ) {
      return;
    }
    let shouldResetLoading = false;
    let requestId;
    const retryPaymentOptionsWithFreshSplitOrder = async (
      paymentOptionsAmount
    ) => {
      if (
        isResumingSplitPayment ||
        !retryOnOrderIdError ||
        !displaySplit ||
        !orderId
      ) {
        return false;
      }

      splitPaymentRoutesOrderId.current = "";
      splitPaymentOrderRequest.current = {
        amount:
          splitPaymentOrderRequest.current.amount ||
          splitPaymentState.amount ||
          checkoutSplitPaymentAmount ||
          "",
        orderId: "",
      };
      fpi.custom.setValue("checkoutSplitPaymentOrderId", "");
      if (isRunningOnClient()) {
        try {
          sessionStorage.removeItem(SPLIT_ORDER_STORAGE_KEY);
        } catch (error) {
          // Ignore storage failures and continue with the fresh in-memory order.
        }
      }

      const splitOrderAmount =
        splitPaymentOrderRequest.current.amount ||
        splitPaymentState.amount ||
        checkoutSplitPaymentAmount ||
        paymentOptionsAmount;
      const freshOrderId = await ensureSplitPaymentOrderId({
        amount: splitOrderAmount,
        forceCreate: true,
        splitPaymentConfig: {
          ...resolvedSplitPaymentConfig,
          ...(checkoutSplitCodPaymentActive
            ? {
                isSplitCodOrder: true,
                is_split_cod_order: true,
              }
            : {}),
        },
      });

      if (!freshOrderId) {
        return false;
      }

      splitPaymentOrderRequest.current = {
        amount: splitOrderAmount || "",
        orderId: freshOrderId,
      };
      fpi.custom.setValue("checkoutSplitPaymentOrderId", freshOrderId);
      setSplitPaySessionStorage(
        true,
        checkoutSplitCodPaymentActive ? 2 : responseSplitTotalSplits,
        {
          addressId: address_id,
          billingAddressId: billing_address_id || address_id,
          cartItemCount,
          cartId: cart_id,
          checkoutId: currentSplitCheckoutId,
          isSplitCod: checkoutSplitCodPaymentActive,
          orderId: freshOrderId,
          remainingAmount:
            getSplitPaymentNumericAmount(
              customValues.checkoutSplitPaymentRemainingAmount
            ) || paymentOptionsAmount,
          totalAmount: checkoutAmount,
        }
      );

      await showPaymentOptions(paymentOptionsAmount, displaySplit, {
        ...options,
        orderId: freshOrderId,
        retryOnOrderIdError: false,
      });

      return true;
    };

    try {
      if (isResumingSplitPayment && !allowResumePaymentOptionsFetch) {
        return;
      }

      // setShowShipment(false);
      // showPaymentHandler(true);
      const currentCart =
        fpi.getters.CART_ITEMS?.(fpi.store?.getState?.()) || bagData;
      const currentTotal = currentCart.breakup_values?.display?.find(
        (item) => item.key === "total"
      )?.value;
      const finalAmount =
        amount !== undefined && amount !== null
          ? amount
          : (currentTotal ??
            totalPrice ??
            checkoutAmountRef.current ??
            checkoutAmount);
      // Use cartData?.id as fallback when cart_id from URL is null
      const resolvedCartId = cart_id || cartData?.id;
      if (!resolvedCartId) {
        console.error("Cart ID not available for payment options");
        return;
      }
      const paymentPayload = {
        pincode: localStorage?.getItem("pincode") || "",
        cartId: resolvedCartId,
        checkoutMode: "self",
        amount: finalAmount
          ? Math.round(getSplitPaymentNumericAmount(finalAmount) * 100)
          : 0,
        ...(displaySplit && canUseSplitPayment ? { displaySplit: true } : {}),
        ...(orderId ? { orderId } : {}),
      };
      if (
        !forceRefresh &&
        shouldSkipDuplicatePaymentModeRoutesRequest(paymentPayload) &&
        paymentOptionsRequestId.current > 0
      ) {
        return;
      }

      requestId = ++paymentOptionsRequestId.current;
      setArePaymentOptionsReady(false);
      shouldResetLoading = !suppressLoading;
      if (!suppressLoading) {
        if (keepSplitPaymentVisible) {
          setIsPaymentOptionsRefreshing(true);
        } else {
          setIsLoading(true);
        }
      }
      if (isResumingSplitPayment) {
        setHasSplitPaymentOptionsError(false);
      }
      const res = await fpi.executeGQL(PAYMENT_OPTIONS, paymentPayload);
      const paymentOptionsErrorMessage = getPaymentOptionsErrorMessage(res);
      const shouldRetryOrderIdError =
        isSplitPaymentOrderIdErrorMessage(paymentOptionsErrorMessage) ||
        (orderId && isPaymentOptionsNullStoreError(paymentOptionsErrorMessage));

      if (shouldRetryOrderIdError) {
        const didRetry =
          await retryPaymentOptionsWithFreshSplitOrder(finalAmount);

        if (didRetry) {
          return;
        }
      }

      if (isResumingSplitPayment && paymentOptionsErrorMessage) {
        let resolvedPaymentOptionsErrorMessage = paymentOptionsErrorMessage;

        if (isPaymentOptionsNullStoreError(paymentOptionsErrorMessage)) {
          resolvedPaymentOptionsErrorMessage =
            "Split payment transaction time limit has expired. Please start a new split payment.";
        }

        setHasSplitPaymentOptionsError(true);
        payment?.setErrorMessage?.(resolvedPaymentOptionsErrorMessage);
      }
      if (requestId === paymentOptionsRequestId.current) {
        setArePaymentOptionsReady(
          !paymentOptionsErrorMessage &&
            res?.data?.paymentModeRoutes?.success !== false &&
            Array.isArray(
              res?.data?.paymentModeRoutes?.payment_options?.payment_option
            )
        );
      }
    } catch (error) {
      console.error("Error fetching payment options:", error);
      const paymentOptionsErrorMessage =
        getPaymentOptionsErrorMessage(error) || error?.message;
      const shouldRetryOrderIdError =
        isSplitPaymentOrderIdErrorMessage(paymentOptionsErrorMessage) ||
        (orderId && isPaymentOptionsNullStoreError(paymentOptionsErrorMessage));

      if (shouldRetryOrderIdError) {
        const didRetry = await retryPaymentOptionsWithFreshSplitOrder(
          amount !== undefined && amount !== null ? amount : checkoutAmount
        );

        if (didRetry) {
          return;
        }
      }

      if (isResumingSplitPayment) {
        setHasSplitPaymentOptionsError(true);
        payment?.setErrorMessage?.(
          isPaymentOptionsNullStoreError(paymentOptionsErrorMessage)
            ? "Split payment transaction time limit has expired. Please start a new split payment."
            : paymentOptionsErrorMessage || t("resource.common.error_message")
        );
      }
    } finally {
      if (shouldResetLoading) {
        if (keepSplitPaymentVisible) {
          setIsPaymentOptionsRefreshing(false);
        } else {
          setIsLoading(false);
        }
      }
    }
  }

  useEffect(() => {
    if (
      !isResumingSplitPayment ||
      !splitOrderIdParam ||
      !hasSplitResumeOrderRequestCompleted ||
      !splitResumePaymentOptionsAmount
    ) {
      return;
    }

    const requestKey = getSplitPaymentRoutesRequestKey(
      splitOrderIdParam,
      splitResumePaymentOptionsAmount
    );

    if (splitPaymentRoutesOrderId.current === requestKey) {
      return;
    }

    splitPaymentRoutesOrderId.current = requestKey;
    setLatestCheckoutAmount(splitResumePaymentOptionsAmount);
    showPaymentOptions(splitResumePaymentOptionsAmount, true, {
      allowResumePaymentOptionsFetch: true,
      keepSplitPaymentVisible: true,
      orderId: splitOrderIdParam,
    });
  }, [
    hasSplitResumeOrderRequestCompleted,
    isResumingSplitPayment,
    splitOrderIdParam,
    splitResumePaymentOptionsAmount,
    setLatestCheckoutAmount,
  ]);

  const cartCoupon = useCartCoupon({
    fpi,
    cartData: bagData,
    showPaymentOptions,
    setShowShipment,
    setShowPayment,
    setIsLoading,
    currentStepIdx,
    setCheckoutAmount: setLatestCheckoutAmount,
    shouldValidateSplitCouponFirst: Boolean(
      paymentMethodSplitPaymentConfig?.shouldValidateSplitCouponFirst ||
      paymentMethodSplitPaymentConfig?.should_validate_split_coupon_first
    ),
    splitCouponValidationPayload,
    // Order Summary reads SHIPMENTS, separately from the coupon/price cart store.
    onCartUpdated: async (updatedCart) => {
      if (!address_id) return;

      const response = await fpi.executeGQL(FETCH_SHIPMENTS, {
        addressId: address_id,
        id: updatedCart?.id || cart_id || bagData?.id,
        buyNow: isBuyNowCheckout,
      });

      if (response?.errors?.length || !response?.data?.cartShipmentDetails) {
        throw new Error(
          "Unable to refresh checkout shipments after coupon update"
        );
      }
    },
  });
  const {
    availableCouponList,
    successCoupon,
    isCouponValid,
    inValidCouponData,
    ...restCouponProps
  } = cartCoupon;
  removeAppliedCouponRef.current = () => {
    if (!successCoupon?.uid || !restCouponProps.onRemoveCouponClick) {
      return Promise.resolve(false);
    }

    return restCouponProps.onRemoveCouponClick(successCoupon.uid);
  };

  useEffect(() => {
    let active = true;
    setIsApiLoading(true);
    setCheckoutLoadError(false);
    paymentReturnRecoveryRequestRef.current += 1;
    const urlCartId = searchParams.get("id");
    const payload = {
      buyNow: buy_now === "true",
      includeAllItems: true,
      includeBreakup: true,
      includeCodCharges: true,
      id: urlCartId || undefined,
    };
    const fetchCheckoutData = async () => {
      try {
        let cartRequest;
        if (confirmedAddress) {
          const requests = startConfirmedCheckoutRequests(fpi, {
            cartId: urlCartId,
            addressId: searchParams.get("address_id"),
            buyNow: buy_now === "true",
          });
          initialShipmentRequest.current = requests.shipmentRequest;
          cartRequest = requests.cartRequest;
        } else {
          cartRequest = fpi.executeGQL(CHECKOUT_LANDING, payload);
        }
        const res = await cartRequest;
        if (!active) return;
        if (confirmedAddress && (res?.errors?.length || !res?.data?.cart))
          throw new Error("Unable to refresh checkout totals.");
        const breakupValues = res?.data?.cart?.breakup_values?.display;
        const amount =
          breakupValues && breakupValues.length > 0
            ? breakupValues[breakupValues.length - 1]?.value
            : 0;
        setLatestCheckoutAmount(amount);
        // When payment fails and URL has payment_mode/aggregator_name,
        // open payment section and close order summary
        // If URL has payment_mode/aggregator_name, it indicates a payment attempt was made
        // If we're back on checkout (not order status), it likely means payment failed
        const hasPaymentParams = payment_mode || aggregator_name;
        const hasError = error || transactionFailed;

        if (isResumingSplitPayment && splitOrderIdParam) {
          if (splitResumeAmountParam) {
            setLatestCheckoutAmount(splitResumeAmountParam);
          }
          showPaymentHandler(true);
          showShipmentHandler(false);
        } else if (hasPaymentParams && amount) {
          // Open payment section and close order summary to show payment method/error
          // If URL has payment_mode/aggregator_name, it indicates a payment attempt was made
          // If we're back on checkout (not order status), it likely means payment failed
          showPaymentHandler(true);
          showShipmentHandler(false);
          // Fetch payment options to show payment methods and any errors.
          // Shipments are still loading here, so a direct showPaymentOptions
          // call would be dropped by its shipment guard; queue it instead.
          setIsPaymentReturnOptionsPending(true);
        } else if (hasError && amount) {
          // If there's an error but no payment params, still open payment section
          showPaymentHandler(true);
          showShipmentHandler(false);
          setIsPaymentReturnOptionsPending(true);
        } else if (
          (hasPaymentParams || hasError) &&
          !(breakupValues && breakupValues.length > 0)
        ) {
          // Returned from a failed/cancelled payment but the cart came back
          // without totals: re-read it once before opening payment.
          setIsPaymentReturnCartRecoveryPending(true);
        }
      } catch (err) {
        if (active && confirmedAddress) setCheckoutLoadError(true);
        else if (
          active &&
          !isResumingSplitPayment &&
          (payment_mode || aggregator_name || error || transactionFailed)
        ) {
          setIsPaymentReturnCartRecoveryPending(true);
        }
        console.error("checkout error", err);
      } finally {
        if (active) setIsApiLoading(false);
      }
    };

    fetchCheckoutData();
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fpi, buy_now, checkoutLoadAttempt]);

  useEffect(() => {
    if (user_id && checkoutAmount === 0) {
      fetchCreditNoteBalance("creditnote", checkoutAmount);
    }
  }, [user_id, checkoutAmount]);

  function showPaymentHandler(flag) {
    setShowPayment(flag);
    if (flag) {
      setCurrentStepIdx(2);
    }
  }

  const showShipmentHandler = (flag) => {
    setShowShipment(flag);
    if (flag) {
      setCurrentStepIdx(1);
    }
  };
  useEffect(() => {
    if (!showPayment && !showShipment) {
      setCurrentStepIdx(0);
    }
  }, [showShipment, showPayment]);

  useEffect(() => {
    if (!isBuyNowCheckout || isResumingSplitPayment) {
      return;
    }

    const hasPaymentStateParams =
      payment_mode || aggregator_name || error || transactionFailed;
    const buyNowCheckoutKey = `${urlCartId || cart_id || ""}:${
      address_id || ""
    }`;

    if (
      !buyNowCheckoutKey ||
      hasPaymentStateParams ||
      initializedBuyNowCheckoutKey.current === buyNowCheckoutKey
    ) {
      return;
    }

    const nextStep = address_id ? 1 : 0;

    initializedBuyNowCheckoutKey.current = buyNowCheckoutKey;
    fpi.custom.setValue("currentStep", nextStep);
    fpi.custom.setValue("splitPay", false);
    fpi.custom.setValue("checkoutSplitPaymentSelected", false);
    fpi.custom.setValue("checkoutSplitCodPaymentActive", false);
    setCurrentStepIdx(nextStep);
    setShowShipment(Boolean(address_id));
    setShowPayment(false);
    previousStepIdx.current = nextStep;
  }, [
    address_id,
    aggregator_name,
    cart_id,
    error,
    fpi,
    isBuyNowCheckout,
    isResumingSplitPayment,
    payment_mode,
    transactionFailed,
    urlCartId,
  ]);

  // Ensure payment section stays open when payment params are present (payment failure scenario)
  // This prevents other useEffects from opening shipment and causing visual jerk
  useEffect(() => {
    const hasPaymentParams = payment_mode || aggregator_name;
    if (hasPaymentParams && showPayment && showShipment) {
      // If payment section should be open but shipment is also open, close shipment
      showShipmentHandler(false);
    }
  }, [showPayment, showShipment, payment_mode, aggregator_name]);

  useEffect(() => {}, [user_id]);

  // Push history states when moving forward through steps programmatically
  useEffect(() => {
    // Safety check for SSR
    if (typeof window === "undefined") {
      return;
    }

    // Don't push history if we're handling browser back navigation
    if (isHandlingBrowserBack.current) {
      return;
    }

    try {
      // Push history state when moving to step 1 (summary/shipment)
      if (showShipment && currentStepIdx === 1 && previousStepIdx.current < 1) {
        window.history.pushState({ step: 1 }, "", window.location.href);
        previousStepIdx.current = 1;
      }

      // Push history state when moving to step 2 (payment)
      if (showPayment && currentStepIdx === 2 && previousStepIdx.current < 2) {
        window.history.pushState({ step: 2 }, "", window.location.href);
        previousStepIdx.current = 2;
      }

      // Update previous step ref when on step 0
      // Also replace history state to ensure browser back works correctly
      if (!showShipment && !showPayment && currentStepIdx === 0) {
        previousStepIdx.current = 0;
        // Replace current history state to ensure browser back works correctly
        // Use empty object instead of null to avoid React Router issues
        const currentState = window.history.state;
        if (currentState && currentState.step !== undefined) {
          // Only replace if current state has a step property
          // This ensures browser back can navigate to cart page
          window.history.replaceState({}, "", window.location.href);
        }
      }
    } catch (error) {
      console.error("Error managing history state:", error);
    }
  }, [showShipment, showPayment, currentStepIdx]);

  // Initialize history state if we start on a step > 0
  // Also ensure step 0 has clean history state for browser back to work
  useEffect(() => {
    // Safety check for SSR
    if (typeof window === "undefined") {
      return;
    }

    try {
      if (
        currentStepIdx > 0 &&
        previousStepIdx.current === 0 &&
        !isHandlingBrowserBack.current
      ) {
        window.history.replaceState(
          { step: currentStepIdx },
          "",
          window.location.href
        );
        previousStepIdx.current = currentStepIdx;
      } else if (currentStepIdx === 0) {
        // Ensure step 0 has clean history state for browser back to work
        const currentState = window.history.state;
        if (currentState && currentState.step !== undefined) {
          window.history.replaceState({}, "", window.location.href);
        }
        previousStepIdx.current = 0;
      }
    } catch (error) {
      console.error("Error initializing history state:", error);
    }
  }, [currentStepIdx]);

  const { isShipmentLoading, isCartValid, ...address } = useAddress(
    showShipmentHandler,
    showPaymentHandler,
    fpi,
    {
      ready: !isApiLoading && !checkoutLoadError,
      initialShipmentRequest,
      onCartUpdated: (cart) => {
        const total = cart.breakup_values?.display?.find(
          (item) => item.key === "total"
        )?.value;
        setLatestCheckoutAmount(total ?? cart.breakup_values?.raw?.total ?? 0);
      },
    }
  );

  const { onFailedGetCartShipmentDetails } = address;

  // Payment-return recovery: the initial cart read returned no totals, so
  // re-read the cart once (this repopulates the store / price summary), then
  // open the payment step and queue the payment-options fetch.
  //
  // Neither route into this recovery (an empty breakup on a successful load,
  // or a failed load without a confirmed address) shows an error of its own,
  // so a failed recovery must raise the checkout load error. That shows the
  // existing banner, whose Retry button re-runs the full checkout load,
  // instead of leaving the price summary and payment section empty.
  useEffect(() => {
    if (!isPaymentReturnCartRecoveryPending || isApiLoading) {
      return;
    }

    setIsPaymentReturnCartRecoveryPending(false);
    paymentReturnRecoveryRequestRef.current += 1;
    const request = paymentReturnRecoveryRequestRef.current;
    const isCurrentRequest = () =>
      request === paymentReturnRecoveryRequestRef.current;

    fpi
      .executeGQL(CART_DETAILS, {
        cartId: searchParams.get("id") || undefined,
        buyNow: isBuyNowCheckout,
        includeAllItems: true,
        includeBreakup: true,
        includeCodCharges: true,
      })
      .then((res) => {
        if (!isCurrentRequest()) return;

        const cart = res?.data?.cart;
        const total = cart?.breakup_values?.display?.find(
          (item) => item?.key === "total"
        )?.value;
        // executeGQL resolves with `errors` rather than rejecting, so a failed
        // request arrives here as a missing cart or missing total.
        if (
          res?.errors?.length ||
          !cart ||
          total === undefined ||
          total === null
        ) {
          setCheckoutLoadError(true);
          return;
        }
        // A zero total is valid data: the summary is populated and there is
        // nothing left to pay, so stay on the normal checkout view.
        if (!total) return;

        setLatestCheckoutAmount(total);
        showPaymentHandler(true);
        showShipmentHandler(false);
        setIsPaymentReturnOptionsPending(true);
      })
      .catch((recoveryError) => {
        if (!isCurrentRequest()) return;
        console.error("checkout payment-return recovery failed", recoveryError);
        setCheckoutLoadError(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPaymentReturnCartRecoveryPending, isApiLoading]);

  // Run the queued payment-return fetch as soon as the cart/shipment guard in
  // showPaymentOptions would let it through. Without this, returning from a
  // failed or cancelled payment (any mode) left the payment section empty.
  useEffect(() => {
    if (
      !isPaymentReturnOptionsPending ||
      isApiLoading ||
      isShipmentLoading ||
      isCartValid === false ||
      address.addressUpdatePending?.current
    ) {
      return;
    }

    setIsPaymentReturnOptionsPending(false);
    showPaymentOptions(checkoutAmountRef.current || undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isPaymentReturnOptionsPending,
    isApiLoading,
    isShipmentLoading,
    isCartValid,
  ]);

  useEffect(() => {
    const updateMeta = checkoutMiniCartCartUpdatedAt;
    if (!updateMeta?.timestamp || !cart_id) {
      return;
    }

    if (lastProcessedMiniCartUpdateAt.current === updateMeta.timestamp) {
      return;
    }

    if (`${updateMeta.cartId || ""}` !== `${cart_id}`) {
      return;
    }

    lastProcessedMiniCartUpdateAt.current = updateMeta.timestamp;
    const hasFreshSplitState = Boolean(
      splitPaymentState.selected ||
      splitPaymentSelectedRef.current ||
      isSplitPayValue(checkoutSplitPaymentSelected) ||
      isSplitPayValue(splitPay) ||
      checkoutSplitPaymentAmount ||
      checkoutSplitPaymentOrderId ||
      checkoutSplitCodPaymentActive
    );

    if (!isResumingSplitPayment && hasFreshSplitState) {
      resetFreshSplitPaymentState();
    }

    onFailedGetCartShipmentDetails?.();
  }, [
    cart_id,
    checkoutMiniCartCartUpdatedAt,
    checkoutSplitCodPaymentActive,
    checkoutSplitPaymentAmount,
    checkoutSplitPaymentOrderId,
    checkoutSplitPaymentSelected,
    isResumingSplitPayment,
    onFailedGetCartShipmentDetails,
    resetFreshSplitPaymentState,
    splitPay,
    splitPaymentState.selected,
  ]);

  const addressId = useMemo(() => {
    if (!address) {
      return undefined;
    }

    // First, try to get default address (matches useAddress hook logic)
    // getDefaultAddress already filters for is_default_address: true
    if (
      address.getDefaultAddress &&
      Array.isArray(address.getDefaultAddress) &&
      address.getDefaultAddress.length > 0
    ) {
      const defaultAddressId = address.getDefaultAddress[0]?.id;
      if (defaultAddressId) {
        return defaultAddressId;
      }
    }

    // If no default address, fall back to first address from other addresses
    // This handles guest users or cases where no default address is set
    if (
      address.getOtherAddress &&
      Array.isArray(address.getOtherAddress) &&
      address.getOtherAddress.length > 0
    ) {
      return address.getOtherAddress[0]?.id;
    }

    // If no other addresses, try allAddresses as last resort
    // This ensures we always try to select an address if available
    if (
      address.allAddresses &&
      Array.isArray(address.allAddresses) &&
      address.allAddresses.length > 0
    ) {
      return address.allAddresses[0]?.id;
    }

    return undefined;
  }, [
    address?.getDefaultAddress,
    address?.getOtherAddress,
    address?.allAddresses,
  ]);

  const redirectPaymentOptions = () => {
    if (
      !isResumingSplitPayment &&
      (address.addressUpdatePending?.current ||
        isShipmentLoading ||
        isCartValid === false)
    )
      return;
    setIsLoading(true);
    setShowShipment(false);
    showPaymentHandler(true);
  };

  // Only set default address in URL if there's no address_id in URL params
  // This prevents overriding user's address selection
  useEffect(() => {
    const currentAddressId = searchParams.get("address_id");
    if (addressId && !currentAddressId) {
      const newParams = new URLSearchParams(searchParams);
      newParams.set("address_id", addressId);
      // Use replace: true to avoid creating history entries
      // This prevents browser back from navigating through URL parameter changes
      setSearchParams(newParams, { replace: true });
    }
  }, [addressId, searchParams, setSearchParams]);

  const handlePlaceOrder = async () => {
    if (
      !isResumingSplitPayment &&
      (address.addressUpdatePending?.current ||
        isShipmentLoading ||
        isCartValid === false)
    )
      return;
    if (await payment?.recoverUnavailableStoreCredit?.()) return;

    setIsLoading(true);
    try {
      if (payment?.storeCreditApplied?.isFullyApplied) {
        const { merchant_code, code, aggregator_name } =
          payment?.partialPaymentOption?.list[0];

        const paymentModePayload = {
          id: cart_id,
          address_id,
          payment_mode: code,
          aggregator_name,
          payment_identifier: code,
          merchant_code,
        };
        await payment?.selectPaymentMode(paymentModePayload);
        await payment?.proceedToPay("CREDITNOTE");
      }
    } catch (error) {
    } finally {
      setIsLoading(false);
    }
  };

  const handleStepClick = async (stepIndex, step) => {
    if (stepIndex >= currentStepIdx) {
      return;
    }

    // When clicking on a step, we're going backward, so we don't push history
    // History is pushed when moving forward programmatically

    try {
      switch (stepIndex) {
        case 0: {
          setCurrentStepIdx(0);
          setShowShipment(false);
          setShowPayment(false);
          const newParams = new URLSearchParams(searchParams);
          newParams.delete("address_id");
          // Use replace: true to avoid creating history entries
          // This prevents browser back from navigating through URL parameter changes
          setSearchParams(newParams, { replace: true });
          previousStepIdx.current = 0;
          break;
        }

        case 1:
          setCurrentStepIdx(1);
          setShowShipment(true);
          setShowPayment(false);
          previousStepIdx.current = 1;
          break;

        case 2:
          setCurrentStepIdx(2);
          setShowShipment(false);
          setShowPayment(true);
          if (checkoutAmount) {
            await showPaymentOptions(checkoutAmount);
          }
          previousStepIdx.current = 2;
          break;

        default:
          break;
      }
    } catch (error) {
      console.error("Error handling step click:", error);
    }
  };

  const loader = <Loader customClassName={styles.customizedLoader} />;

  if (!isResumingSplitPayment && exceedsCartQuantity(bagData)) {
    return <div className={`${styles.mainContainer} fontBody`}>
      <p role="alert">{CART_CHECKOUT_MESSAGE}</p>
      <FyButton onClick={() => navigate("/cart/bag")}>Return to cart</FyButton>
    </div>;
  }

  const renderBlocks = ({ blocks = [], globalConfig = {} }) => (
    <div className={`${styles.mainContainer} fontBody`}>
      {blocks?.map((block, index) => {
        const key = `${block.type}_${index}`;

        switch (block.type) {
          case "stepper":
            if (isResumingSplitPayment) {
              return null;
            }

            return (
              <div key={key} className={styles["view-mobile"]}>
                <Stepper
                  steps={steps}
                  currentStepIdx={currentStepIdx}
                  onStepClick={handleStepClick}
                />
              </div>
            );

          case "delivery_header":
            if (isResumingSplitPayment) {
              return null;
            }

            return (
              <div
                className={
                  shouldDisableCheckoutStepActions
                    ? styles.disabledCheckoutStepActions
                    : ""
                }
              >
                <SingleAddress
                  address={address}
                  showShipment={showShipment}
                  showPayment={showPayment}
                  setShowShipment={setShowShipmentWithSplitGuard}
                  setShowPayment={setShowPaymentWithSplitGuard}
                  mapApiKey={mapApiKey}
                  showGoogleMap={isCheckoutMap}
                  isGuestUser={!isLoggedIn}
                  isApiLoading={isApiLoading}
                  getTotalValue={payment?.getTotalValue}
                  showPaymentOptions={showPaymentOptions}
                  acceptOrder={order?.enabled}
                  isCreditNoteApplied={isCreditNoteApplied}
                ></SingleAddress>
              </div>
            );

          case "order_summary":
            if (isResumingSplitPayment) {
              return null;
            }
            if (checkoutLoadError) {
              return (
                <div
                  key={key}
                  role="alert"
                  className={styles.checkoutLoadErrorBanner}
                >
                  <p className={styles.checkoutLoadErrorMessage}>
                    {t("resource.common.error_message")}
                  </p>
                  <button
                    type="button"
                    className={styles.checkoutLoadErrorRetry}
                    onClick={() => setCheckoutLoadAttempt((value) => value + 1)}
                  >
                    {t("resource.common.retry", { defaultValue: "Retry" })}
                  </button>
                </div>
              );
            }

            return (
              <div
                className={
                  shouldDisableCheckoutStepActions
                    ? styles.disabledCheckoutStepActions
                    : ""
                }
              >
                <SinglePageShipment
                  customClassName={styles.customStylesShipment}
                  shipments={shipments}
                  isShipmentLoading={isShipmentLoading}
                  showPaymentOptions={showPaymentOptions}
                  showShipment={showShipment}
                  showPayment={showPayment}
                  setShowShipment={setShowShipmentWithSplitGuard}
                  setShowPayment={setShowPaymentWithSplitGuard}
                  buybox={buybox}
                  payment={{
                    ...payment,
                    isPaymentLoading: isPaymentLoading || isShipmentLoading,
                  }}
                  availableFOCount={fulfillment_option?.count || 1}
                  totalValue={currencyFormat(
                    totalPrice,
                    payment?.getCurrencySymbol ||
                      bagData?.currency?.symbol ||
                      "₹",
                    formatLocale(locale, countryCode, true),
                    null,
                    true
                  )}
                  onPriceDetailsClick={onPriceDetailsClick}
                  isCartValid={isCartValid}
                  redirectPaymentOptions={redirectPaymentOptions}
                  getDeliveryPromise={(promise) =>
                    getFormattedPromise(promise?.iso)
                  }
                  loader={loader}
                  globalConfig={globalConfig}
                ></SinglePageShipment>
              </div>
            );

          case "payment_method":
            return (
              <CheckoutPayment
                payment={paymentWithSplitHandlers}
                showPayment={showPayment}
                isShipmentLoading={isShipmentLoading}
                loader={loader}
                onPriceDetailsClick={onPriceDetailsClick}
                breakUpValues={displayedBreakupValues}
                showPaymentOptions={showPaymentOptions}
                setCancelQrPayment={setCancelQrPayment}
                onFailedGetCartShipmentDetails={onFailedGetCartShipmentDetails}
                isCouponApplied={successCoupon?.is_applied}
                redirectPaymentOptions={redirectPaymentOptions}
                isCouponValid={isCouponValid}
                inValidCouponData={inValidCouponData}
                splitPaymentConfig={paymentMethodSplitPaymentConfig}
              ></CheckoutPayment>
            );

          case "coupons":
            if (isResumingSplitPayment) {
              return null;
            }

            return (
              <Coupon
                successCoupon={successCoupon}
                availableCouponList={availableCouponList}
                {...restCouponProps}
                currencySymbol={currencySymbol}
                currencyCode={bagData?.currency?.code}
                handleRemoveQr={cancelQrPayment}
                isCreditNoteApplied={isCreditNoteApplied}
                isDisabled={shouldDisableCouponActions}
              />
            );

          case "comment":
            if (isResumingSplitPayment) {
              return null;
            }

            return <Comment {...cartComment} />;

          case "price_breakup":
            return (
              <>
                <PriceBreakup
                  customClassName={styles.customStyles}
                  breakUpValues={displayedBreakupValues}
                  cartItemCount={displayedCartItemCount}
                  currencySymbol={currencySymbol}
                  isLoading={
                    isApiLoading ||
                    isShipmentLoading ||
                    isSplitResumeOrderLoading
                  }
                  showItemsCount
                  showTotalDiscount={
                    !isResumingSplitPayment &&
                    globalConfig?.show_cart_discount_preview !== false
                  }
                />
                {/* {shouldShowSplitPaymentSummary && (
                  <SplitPaymentSummary
                    amount={splitPaymentSummaryAmount}
                    config={displayedSplitPaymentSummaryConfig}
                  />
                )} */}
              </>
            );

          case "place_order":
            if (isResumingSplitPayment) {
              return null;
            }

            return (
              <>
                <ZeroPayButton
                  payment={payment}
                  showPayment={showPayment}
                  loader={loader}
                  onPriceDetailsClick={onPriceDetailsClick}
                  isCreditNoteApplied={isCreditNoteApplied}
                />
                {getTotalValue?.() === 0 &&
                  isCreditNoteApplied &&
                  showPayment && (
                    <FyButton
                      onClick={handlePlaceOrder}
                      className={styles.placeOrderBtn}
                      fullWidth
                    >
                      {!isPaymentLoading ? "PLACE ORDER" : loader}
                    </FyButton>
                  )}
              </>
            );
          case "trust_badges":
            return (
              <>
                <TrustBadges />
              </>
            );

          case "customSection":
            return <BlockRenderer key={key} block={block} />;

          default:
            return <div key={key}>Invalid block</div>;
        }
      })}
    </div>
  );
  const checkout = useMemo(() => ({ renderBlocks }), [renderBlocks]);
  return children ? (
    <CheckoutBlocksContext.Provider value={checkout}>
      {children}
    </CheckoutBlocksContext.Provider>
  ) : (
    renderBlocks({ blocks, globalConfig })
  );
}

export const settings = {
  label: "Checkout",
  props: [],
  blocks: [
    {
      type: "stepper",
      name: "Stepper",
      props: [
        {
          type: "header",
          value: "Applicable for only mobile & tablet views",
        },
      ],
    },
    {
      type: "delivery_header",
      name: "Delivery Header",
      props: [],
    },
    {
      type: "order_summary",
      name: "Order Summary",
      props: [],
    },
    {
      type: "payment_method",
      name: "Payment Method",
      props: [],
    },
    {
      type: "coupons",
      name: "Coupons",
      props: [],
    },
    {
      type: "comment",
      name: "Comment",
      props: [],
    },
    {
      type: "price_breakup",
      name: "Price Breakup",
      props: [],
    },
    {
      type: "place_order",
      name: "Place Order Button",
      props: [],
    },
    {
      type: "trust_badges",
      name: "Trust Badges",
      props: [],
    },
  ],
};

export default Component;
