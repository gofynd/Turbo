import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useLocation, useSearchParams } from "react-router-dom";
import {
  useGlobalStore,
  useGlobalTranslation,
  useNavigate,
} from "fdk-core/utils";
import { SectionRenderer } from "fdk-core/components";

import { useLoggedInUser, useThemeConfig } from "../helper/hooks";
import empty from "../assets/images/empty_state.png";
import { ORDER_BY_ID } from "../queries/checkoutQuery";
import Loader from "../components/loader/loader";
import EmptyState from "../components/empty-state/empty-state";
import CancelledIcon from "../assets/images/cancelled.svg";
import OrderPendingIcon from "../assets/images/order-pending.svg";
import TimerIcon from "../assets/images/timer-count-down.svg";
import Modal from "../components/core/modal/modal";
import CountDown from "../components/payment-link/countDown";
import SplitPaymentOrderCard from "@gofynd/theme-template/components/split-payment-order-card/split-payment-order-card";
import "@gofynd/theme-template/components/split-payment-order-card/split-payment-order-card.css";
import {
  currencyFormat,
  formatLocale,
  getGroupedShipmentBags,
  isRunningOnClient,
} from "../helper/utils";
import styles from "../styles/order-status.less";
import { getHelmet } from "../providers/global-provider";
import useOrderPending from "../page-layouts/order-pending/useOrderPending";

const SPLIT_PAY_STORAGE_KEY = "splitPay";
const SPLIT_TOTAL_STORAGE_KEY = "splitPaymentTotalSplits";
const SPLIT_ORDER_STORAGE_KEY = "splitPaymentOrderId";
const SPLIT_CHECKOUT_STORAGE_KEY = "splitPaymentCheckoutId";
const SPLIT_CART_STORAGE_KEY = "splitPaymentCartId";
const SPLIT_ADDRESS_STORAGE_KEY = "splitPaymentAddressId";
const SPLIT_BILLING_ADDRESS_STORAGE_KEY = "splitPaymentBillingAddressId";
const SPLIT_TOTAL_AMOUNT_STORAGE_KEY = "splitPaymentTotalAmount";
const SPLIT_REMAINING_AMOUNT_STORAGE_KEY = "splitPaymentRemainingAmount";
const SPLIT_COD_STORAGE_KEY = "splitPaymentCodEnabled";
const SPLIT_SESSION_STORAGE_KEYS = [
  SPLIT_PAY_STORAGE_KEY,
  SPLIT_TOTAL_STORAGE_KEY,
  SPLIT_ORDER_STORAGE_KEY,
  SPLIT_CHECKOUT_STORAGE_KEY,
  SPLIT_CART_STORAGE_KEY,
  SPLIT_ADDRESS_STORAGE_KEY,
  SPLIT_BILLING_ADDRESS_STORAGE_KEY,
  SPLIT_TOTAL_AMOUNT_STORAGE_KEY,
  SPLIT_REMAINING_AMOUNT_STORAGE_KEY,
  SPLIT_COD_STORAGE_KEY,
];
const AMOUNT_COMPARISON_EPSILON = 0.01;
const ORDER_FETCH_DELAY_MS = 5000;
const SPLIT_ORDER_FIRST_FETCH_DELAY_MS = 5000;
const SPLIT_PAYMENT_TIMEOUT_POLL_DELAY_MS = 5000;
const SPLIT_PAYMENT_TIMEOUT_POLL_ATTEMPTS = 3;
const SPLIT_PAYMENT_CANCELLATION_REASON_TIMEOUT = "timeout";
const ACTIVE_SPLIT_PAYMENT_SHIPMENT_STATUSES = new Set([
  "processing",
  "split payment pending",
]);

function normalizeIdentifier(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
}

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function isTruthyValue(value) {
  return value === true || String(value).toLowerCase() === "true";
}

function getStoredSplitPay() {
  if (!isRunningOnClient()) {
    return false;
  }

  try {
    return sessionStorage.getItem(SPLIT_PAY_STORAGE_KEY) === "true";
  } catch (error) {
    return false;
  }
}

function getSplitTotalFromValue(value) {
  const totalSplits = Number(value);

  return Number.isFinite(totalSplits) ? Math.max(totalSplits, 0) : 0;
}

function getStoredSplitTotal() {
  if (!isRunningOnClient()) {
    return 0;
  }

  try {
    return getSplitTotalFromValue(
      sessionStorage.getItem(SPLIT_TOTAL_STORAGE_KEY)
    );
  } catch (error) {
    return 0;
  }
}

function getStoredSplitValue(key) {
  if (!isRunningOnClient()) {
    return "";
  }

  try {
    return sessionStorage.getItem(key) || "";
  } catch (error) {
    return "";
  }
}

function getStoredSplitCheckoutContext() {
  return {
    addressId: getStoredSplitValue(SPLIT_ADDRESS_STORAGE_KEY),
    billingAddressId: getStoredSplitValue(SPLIT_BILLING_ADDRESS_STORAGE_KEY),
    cartId: getStoredSplitValue(SPLIT_CART_STORAGE_KEY),
    checkoutId: getStoredSplitValue(SPLIT_CHECKOUT_STORAGE_KEY),
    isSplitCod: getStoredSplitValue(SPLIT_COD_STORAGE_KEY),
    orderId: getStoredSplitValue(SPLIT_ORDER_STORAGE_KEY),
    remainingAmount: getStoredSplitValue(SPLIT_REMAINING_AMOUNT_STORAGE_KEY),
    totalAmount: getStoredSplitValue(SPLIT_TOTAL_AMOUNT_STORAGE_KEY),
  };
}

function isLikelySplitCodCallback({
  hasSplitPayParam,
  resolvedSplitTotal,
  searchParams,
  storedSplitCheckoutContext,
}) {
  const status = String(searchParams.get("status") || "").toLowerCase();
  const remainingAmount = getNumericAmount(
    storedSplitCheckoutContext.remainingAmount
  );
  const totalAmount = getNumericAmount(storedSplitCheckoutContext.totalAmount);

  return (
    hasSplitPayParam &&
    status === "complete" &&
    resolvedSplitTotal === 2 &&
    remainingAmount > 0 &&
    totalAmount > remainingAmount
  );
}

function clearStoredSplitPay() {
  if (!isRunningOnClient()) {
    return;
  }

  try {
    sessionStorage.removeItem(SPLIT_PAY_STORAGE_KEY);
  } catch (error) {
    // Ignore storage failures after the URL has become the source of truth.
  }
}

function clearStoredSplitTotal() {
  if (!isRunningOnClient()) {
    return;
  }

  try {
    sessionStorage.removeItem(SPLIT_TOTAL_STORAGE_KEY);
  } catch (error) {
    // Ignore storage failures after payment has failed.
  }
}

function clearStoredSplitSession() {
  if (!isRunningOnClient()) {
    return;
  }

  try {
    SPLIT_SESSION_STORAGE_KEYS.forEach((key) => sessionStorage.removeItem(key));
  } catch (error) {
    // Ignore storage failures after the order API has become the source of truth.
  }
}

function getOrderCurrencySymbol(orderData) {
  return (
    orderData?.breakup_values?.find((item) => item?.currency_symbol)
      ?.currency_symbol ||
    orderData?.shipments?.find((shipment) => shipment?.prices?.currency_symbol)
      ?.prices?.currency_symbol ||
    orderData?.shipments
      ?.flatMap((shipment) => shipment?.bags || [])
      ?.find((bag) => bag?.currency_symbol)?.currency_symbol ||
    "₹"
  );
}

function getOrderPriceSummary(orderData) {
  return (orderData?.shipments || []).reduce(
    (summary, shipment) => {
      const prices = shipment?.prices || {};

      return {
        amountPaid: summary.amountPaid + (Number(prices.amount_paid) || 0),
        priceEffective:
          summary.priceEffective + (Number(prices.price_effective) || 0),
      };
    },
    {
      amountPaid: 0,
      priceEffective: 0,
    }
  );
}

function getOrderTotalAmount(orderData) {
  const priceSummary = getOrderPriceSummary(orderData);

  if (priceSummary.priceEffective) {
    return priceSummary.priceEffective;
  }

  const totalBreakup = orderData?.breakup_values?.find((item) => {
    const identifier = String(
      item?.key || item?.name || item?.display || ""
    ).toLowerCase();

    return identifier === "total";
  });

  if (totalBreakup?.value !== undefined && totalBreakup?.value !== null) {
    return Number(totalBreakup.value) || 0;
  }

  const shipmentTotal = (orderData?.shipments || []).reduce(
    (total, shipment) =>
      total + (Number(shipment?.total_details?.total_price) || 0),
    0
  );

  if (shipmentTotal > 0) {
    return shipmentTotal;
  }

  return (orderData?.shipments || [])
    .flatMap((shipment) => shipment?.payment_info || [])
    .reduce(
      (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
      0
    );
}

function isAmountToBeCollectedBreakupItem(item) {
  return [item?.key, item?.name, item?.display].some(
    (identifier) => normalizeIdentifier(identifier) === "amount to be collected"
  );
}

function getOrderBreakupValues(orderData) {
  if (Array.isArray(orderData?.breakup_values)) {
    return orderData.breakup_values;
  }

  return Array.isArray(orderData?.breakupValues) ? orderData.breakupValues : [];
}

function getAmountToBeCollectedBreakup(orderData) {
  return getOrderBreakupValues(orderData).find(
    isAmountToBeCollectedBreakupItem
  );
}

function hasAmountToBeCollectedBreakup(orderData) {
  return Boolean(getAmountToBeCollectedBreakup(orderData));
}

function getResolvedOrderTotalAmount(orderData, storedSplitCheckoutContext) {
  return (
    getOrderTotalAmount(orderData) ||
    getNumericAmount(storedSplitCheckoutContext?.totalAmount)
  );
}

function isAmountCovered(amount, totalAmount) {
  return totalAmount > 0 && amount + AMOUNT_COMPARISON_EPSILON >= totalAmount;
}

function isCompletedPayment(paymentInfo) {
  const status = String(paymentInfo?.status || "").toLowerCase();

  return ["paid", "success", "successful", "complete", "completed"].includes(
    status
  );
}

function isUnpaidPayment(paymentInfo) {
  const status = String(paymentInfo?.status || "").toLowerCase();

  return ["unpaid", "not_paid", "not paid"].includes(status);
}

function isCodPayment(paymentInfo) {
  const paymentIdentifiers = [
    paymentInfo?.mop,
    paymentInfo?.mode,
    paymentInfo?.code,
    paymentInfo?.name,
    paymentInfo?.display_name,
    paymentInfo?.payment_mode,
  ].map((item) => String(item || "").toUpperCase());

  return paymentIdentifiers.some(
    (item) =>
      item === "COD" ||
      item.includes("CASH ON DELIVERY") ||
      item.includes("CASH_ON_DELIVERY")
  );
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

function getOrderAddressId(orderData) {
  const shipmentWithAddress = (orderData?.shipments || []).find(
    (shipment) => shipment?.delivery_address || shipment?.delivery_address_id
  );
  const deliveryAddress = shipmentWithAddress?.delivery_address || {};

  return (
    deliveryAddress?.id ||
    deliveryAddress?.address_id ||
    shipmentWithAddress?.delivery_address_id ||
    orderData?.delivery_address_id ||
    orderData?.address_id ||
    ""
  );
}

function getNumericAmount(value) {
  const numericAmount = Number(String(value || "").replace(/[^\d.]/g, ""));

  return Number.isFinite(numericAmount) ? numericAmount : 0;
}

function roundPaymentAmount(value) {
  const amount = Number(value) || 0;

  return Math.round(amount * 100) / 100;
}

function getSplitCodRemainingAmount({
  orderData,
  searchParams,
  storedSplitCheckoutContext,
}) {
  const paramAmount = getNumericAmount(searchParams.get("remaining_amount"));

  if (paramAmount > 0) {
    return paramAmount;
  }

  const storedAmount = getNumericAmount(
    storedSplitCheckoutContext.remainingAmount
  );

  if (storedAmount > 0) {
    return storedAmount;
  }

  return Math.max(
    getResolvedOrderTotalAmount(orderData, storedSplitCheckoutContext) -
      getOrderPaymentInfoTotalAmount(orderData),
    0
  );
}

function getSplitCodPaymentPayload({ amount, orderId }) {
  const codPaymentMeta = {
    merchant_code: "COD",
    payment_gateway: "Fynd",
    payment_identifier: "COD",
  };

  return {
    aggregator_name: "Fynd",
    amount: roundPaymentAmount(amount),
    merchant_code: "COD",
    name: "COD",
    order_id: orderId,
    payment: {
      code: "COD",
      display_name: "Cash On Delivery",
      merchant_code: "COD",
      name: "COD",
      payment_meta: codPaymentMeta,
    },
    payment_identifier: "COD",
    payment_mode: "COD",
    paymentflow: codPaymentMeta,
  };
}

function isSuccessfulSplitCodPaymentResponse(response) {
  const payload = response?.payload || response?.data || response || {};
  const createPaymentOrder =
    payload?.data?.createPaymentOrder ||
    payload?.createPaymentOrder ||
    response?.data?.createPaymentOrder ||
    {};
  const checkoutCart =
    payload?.data?.checkoutCart ||
    payload?.checkoutCart ||
    response?.data?.checkoutCart ||
    {};
  const checkoutCartData = checkoutCart?.data || {};

  return (
    payload?.success === true ||
    createPaymentOrder?.success === true ||
    checkoutCart?.success === true ||
    Boolean(
      payload?.order_id ||
      payload?.data?.order_id ||
      createPaymentOrder?.order_id ||
      createPaymentOrder?.data?.order_id ||
      checkoutCart?.order_id ||
      checkoutCartData?.order_id
    )
  );
}

function getOrderTransactionTimeout(orderData) {
  const timeoutCandidates = [
    orderData?.transaction_timeout,
    orderData?.transactionTimeout,
    orderData?.meta?.transaction_timeout,
    orderData?.meta?.transactionTimeout,
    ...(orderData?.shipments || []).flatMap((shipment) => [
      shipment?.custom_meta?.transaction_timeout,
      shipment?.custom_meta?.transactionTimeout,
      shipment?.meta?.transaction_timeout,
      shipment?.meta?.transactionTimeout,
      shipment?.payment?.transaction_timeout,
      shipment?.payment?.transactionTimeout,
      ...(shipment?.payment_info || []).flatMap((paymentInfo) => [
        paymentInfo?.transaction_timeout,
        paymentInfo?.transactionTimeout,
        paymentInfo?.meta?.transaction_timeout,
        paymentInfo?.meta?.transactionTimeout,
      ]),
    ]),
  ]
    .map((transactionTimeout) => ({
      time: getTransactionTimeoutTime(transactionTimeout),
      transactionTimeout,
    }))
    .filter(({ time }) => time > 0)
    .sort((a, b) => b.time - a.time);

  return timeoutCandidates[0]?.transactionTimeout || "";
}

function getTransactionTimeoutTime(transactionTimeout) {
  if (!transactionTimeout) {
    return 0;
  }

  const timeoutTime = new Date(transactionTimeout).getTime();

  return Number.isNaN(timeoutTime) ? 0 : timeoutTime;
}

function isFutureTransactionTimeout(transactionTimeout) {
  return getTransactionTimeoutTime(transactionTimeout) > Date.now();
}

function isActiveSplitPaymentShipment(shipment) {
  const statusIdentifiers = [
    shipment?.shipment_status?.value,
    shipment?.shipment_status?.title,
  ]
    .map(normalizeIdentifier)
    .filter(Boolean);

  return (
    statusIdentifiers.length > 0 &&
    statusIdentifiers.some((status) =>
      ACTIVE_SPLIT_PAYMENT_SHIPMENT_STATUSES.has(status)
    )
  );
}

function hasInactiveSplitPaymentShipment(orderData) {
  const shipments = Array.isArray(orderData?.shipments)
    ? orderData.shipments
    : [];

  return shipments.some((shipment) => {
    const hasShipmentStatus =
      shipment?.shipment_status?.value || shipment?.shipment_status?.title;

    return hasShipmentStatus && !isActiveSplitPaymentShipment(shipment);
  });
}

function getOrderPaidAmount(orderData) {
  const orderPriceSummary = getOrderPriceSummary(orderData);

  if (orderPriceSummary.amountPaid) {
    return orderPriceSummary.amountPaid;
  }

  return getOrderPaymentInfos(orderData)
    .filter(isCompletedPayment)
    .reduce(
      (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
      0
    );
}

function getCompletedSplitPaymentCount(orderData) {
  return getOrderPaymentInfos(orderData).filter(isCompletedPayment).length;
}

function getOrderPaymentInfoTotalAmount(orderData) {
  return getOrderPaymentInfos(orderData).reduce(
    (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
    0
  );
}

function isOrderTotalCoveredByPaidAmount(
  orderData,
  storedSplitCheckoutContext
) {
  return isAmountCovered(
    getOrderPaidAmount(orderData),
    getResolvedOrderTotalAmount(orderData, storedSplitCheckoutContext)
  );
}

function hasFinalCodPaymentCoveringOrderTotal(
  orderData,
  storedSplitCheckoutContext
) {
  const paymentInfos = getOrderPaymentInfos(orderData);
  const lastPaymentInfo = paymentInfos[paymentInfos.length - 1];

  return (
    isCodPayment(lastPaymentInfo) &&
    isAmountCovered(
      getOrderPaymentInfoTotalAmount(orderData),
      getResolvedOrderTotalAmount(orderData, storedSplitCheckoutContext)
    )
  );
}

function hasFinalUnpaidCodSplit(
  orderData,
  storedSplitCheckoutContext,
  totalSplits = 0
) {
  const paymentInfos = getOrderPaymentInfos(orderData);
  const lastPaymentInfo = paymentInfos[paymentInfos.length - 1];

  return (
    totalSplits > 0 &&
    paymentInfos.length === totalSplits &&
    isUnpaidPayment(lastPaymentInfo) &&
    hasFinalCodPaymentCoveringOrderTotal(orderData, storedSplitCheckoutContext)
  );
}

function getSplitRemainingAmount(
  orderData,
  storedSplitCheckoutContext,
  totalSplits = 0
) {
  const amountToBeCollected = getNumericAmount(
    getAmountToBeCollectedBreakup(orderData)?.value
  );

  if (amountToBeCollected > 0) {
    return amountToBeCollected;
  }

  const storedTotalAmount = getNumericAmount(
    storedSplitCheckoutContext.totalAmount
  );
  const storedRemainingAmount = getNumericAmount(
    storedSplitCheckoutContext.remainingAmount
  );
  const orderTotalAmount = getOrderTotalAmount(orderData);
  const paidAmount = getOrderPaidAmount(orderData);
  const totalAmount = storedTotalAmount || orderTotalAmount;
  const completedSplitCount = getCompletedSplitPaymentCount(orderData);

  if (totalSplits > 0 && completedSplitCount < totalSplits) {
    return storedRemainingAmount || Math.max(totalAmount - paidAmount, 0);
  }

  if (orderTotalAmount > 0 && paidAmount >= orderTotalAmount) {
    return 0;
  }

  if (totalAmount > paidAmount) {
    return totalAmount - paidAmount;
  }

  return storedRemainingAmount;
}

function isSplitPaymentComplete(
  orderData,
  storedSplitCheckoutContext,
  totalSplits = 0
) {
  if (
    isOrderTotalCoveredByPaidAmount(orderData, storedSplitCheckoutContext) ||
    hasFinalCodPaymentCoveringOrderTotal(orderData, storedSplitCheckoutContext)
  ) {
    return true;
  }

  if (totalSplits > 0) {
    return (
      getCompletedSplitPaymentCount(orderData) >= totalSplits ||
      hasFinalUnpaidCodSplit(orderData, storedSplitCheckoutContext, totalSplits)
    );
  }

  return false;
}

function getSplitPaymentOrderCardData({ countryCode, locale, orderData }) {
  const currencySymbol = getOrderCurrencySymbol(orderData);
  const currencyLocale = formatLocale(locale, countryCode, true);
  const totalAmountValue = getOrderTotalAmount(orderData);
  const paymentInfos = getOrderPaymentInfos(orderData);
  const completedPaymentInfos = paymentInfos.filter(isCompletedPayment);
  const paidAmount = completedPaymentInfos.reduce(
    (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
    0
  );
  const hasRemainingAmount =
    hasAmountToBeCollectedBreakup(orderData) ||
    (totalAmountValue > 0 && !isAmountCovered(paidAmount, totalAmountValue));
  const payments = completedPaymentInfos.map((paymentInfo, index) => {
    const method = paymentInfo?.display_name || paymentInfo?.mode || "";

    return {
      amount: currencyFormat(
        paymentInfo.amount,
        currencySymbol,
        currencyLocale,
        null,
        true
      ),
      method: method ? `via ${method}` : "",
      status: "complete",
      title: `Payment ${index + 1}`,
    };
  });

  if (hasRemainingAmount) {
    payments.push({
      amount: "",
      status: "pending",
      title: `Payment ${completedPaymentInfos.length + 1}`,
    });
  }

  return {
    payments,
    totalAmount: currencyFormat(
      totalAmountValue,
      currencySymbol,
      currencyLocale,
      null,
      true
    ),
  };
}

function OrderPolling() {
  const { t } = useGlobalTranslation("translation");
  return (
    <EmptyState
      description={t("resource.order.polling.description")}
      Icon={<OrderPendingIcon />}
      title={t("resource.order.polling.pending")}
      btnLink="/"
      btnTitle={t("resource.common.continue_shopping")}
    />
  );
}

function SplitPaymentCancellationSuccess({
  onContinueShopping,
  title = "Cancelled By Customer",
}) {
  return (
    <section
      className={styles.splitPaymentCancellationSuccess}
      aria-labelledby="split-payment-cancellation-title"
      aria-describedby="split-payment-cancellation-message"
    >
      <div className={styles.splitPaymentCancellationIcon}>
        <CancelledIcon />
      </div>
      <div className={styles.splitPaymentCancellationText}>
        <h2 id="split-payment-cancellation-title">{title}</h2>
        <p id="split-payment-cancellation-message">
          Your order has been successfully cancelled. Any deducted amount will
          be refunded automatically within 5-7 business days.
        </p>
      </div>
      <button
        type="button"
        className={styles.splitPaymentCancellationButton}
        onClick={onContinueShopping}
      >
        Continue shopping
      </button>
    </section>
  );
}

function OrderStatus({ fpi }) {
  const location = useLocation();
  const [searchParams, setSearchParams] = useSearchParams();
  const success = searchParams.get("success");
  const orderIdParam = searchParams.get("order_id");
  const splitPayParam = searchParams.get("splitPay");
  const splitCodParam =
    searchParams.get("split_cod") || searchParams.get("splitCod");
  const resumeSplitCodParam =
    searchParams.get("resume_split_cod") || searchParams.get("resumeSplitCod");
  const [orderData, setOrderData] = useState(null);
  const { loggedIn: isLoggedIn } = useLoggedInUser(fpi);
  const [attempts, setAttempts] = useState(0);
  const [showPolling, setShowPolling] = useState(false);
  const [showSplitPaymentCancelled, setShowSplitPaymentCancelled] = useState(
    () => isTruthyValue(searchParams.get("cancelled"))
  );
  const [splitPaymentCancellationReason, setSplitPaymentCancellationReason] =
    useState(() =>
      isTruthyValue(searchParams.get("timeout")) ||
      searchParams.get("cancelled_reason") ===
        SPLIT_PAYMENT_CANCELLATION_REASON_TIMEOUT
        ? SPLIT_PAYMENT_CANCELLATION_REASON_TIMEOUT
        : ""
    );
  const [isSplitPaymentTimedOut, setIsSplitPaymentTimedOut] = useState(() =>
    isTruthyValue(searchParams.get("timeout"))
  );
  const [isCreatingSplitCodPayment, setIsCreatingSplitCodPayment] =
    useState(false);
  const splitPaymentTimeoutCheckRef = useRef(false);
  const splitPaymentOrderRefreshKeyRef = useRef("");
  const splitCodPaymentRequestRef = useRef(false);
  const splitCodPaymentCreatedRef = useRef(false);
  const navigate = useNavigate();
  const { t } = useGlobalTranslation("translation");
  const { globalConfig } = useThemeConfig({ fpi });
  const handleSplitPaymentOrderCancelled = useCallback((isCancelled) => {
    if (isCancelled) {
      setSplitPaymentCancellationReason("");
    }

    setShowSplitPaymentCancelled(isCancelled);
  }, []);
  const { cancelOrder } = useOrderPending({
    onOrderRefresh: setOrderData,
    orderData,
    setOrderCancelled: handleSplitPaymentOrderCancelled,
  });
  const page = useGlobalStore(fpi.getters.PAGE) || {};
  const [storedSplitPay, setStoredSplitPay] = useState(getStoredSplitPay);
  const [storedSplitTotal, setStoredSplitTotal] = useState(getStoredSplitTotal);
  const [storedSplitCheckoutContext] = useState(getStoredSplitCheckoutContext);
  const orderId =
    orderIdParam ||
    (isTruthyValue(splitPayParam) || isTruthyValue(splitCodParam)
      ? storedSplitCheckoutContext.orderId
      : "");
  const { language, countryCode } =
    useGlobalStore(fpi.getters.i18N_DETAILS) || {};
  const locale = language?.locale;
  const { sections = [] } = page || {};
  const title = useMemo(() => t("resource.order_status.page_title"), [t]);
  const helmetEl = getHelmet({ title });
  const hasSplitPayParam = isTruthyValue(splitPayParam);
  const splitTotalParam = getSplitTotalFromValue(
    searchParams.get("total_splits")
  );
  const resolvedSplitTotal = splitTotalParam || storedSplitTotal;
  const isSplitCodOrderStatus =
    isTruthyValue(splitCodParam) ||
    isTruthyValue(storedSplitCheckoutContext.isSplitCod) ||
    isLikelySplitCodCallback({
      hasSplitPayParam,
      resolvedSplitTotal,
      searchParams,
      storedSplitCheckoutContext,
    });
  const isResumeSplitCodOrderStatus = isTruthyValue(resumeSplitCodParam);
  const showSplitPaymentOrderCard = hasSplitPayParam || storedSplitPay;
  const isServerConfirmedSplitPaymentOrder = isTruthyValue(
    orderData?.meta?.is_split_payment_order
  );
  const isCompletedSplitPaymentOrder =
    showSplitPaymentOrderCard &&
    isSplitPaymentComplete(
      orderData,
      storedSplitCheckoutContext,
      resolvedSplitTotal
    );
  const shouldShowSplitPaymentResumeCard =
    isServerConfirmedSplitPaymentOrder &&
    hasAmountToBeCollectedBreakup(orderData);
  const transactionTimeout = getOrderTransactionTimeout(orderData);
  const splitPaymentCompletedCount = getCompletedSplitPaymentCount(orderData);
  const displayTransactionTimeout = transactionTimeout;
  const splitPaymentOrderCardData = useMemo(
    () =>
      getSplitPaymentOrderCardData({
        countryCode,
        locale,
        orderData,
        totalSplits: resolvedSplitTotal,
      }),
    [countryCode, locale, orderData, resolvedSplitTotal]
  );

  useEffect(() => {
    if (!isFutureTransactionTimeout(displayTransactionTimeout)) {
      return;
    }

    splitPaymentTimeoutCheckRef.current = false;
    setIsSplitPaymentTimedOut(false);
  }, [displayTransactionTimeout]);

  const handleProcessRemainingAmount = useCallback(() => {
    if (isSplitPaymentTimedOut) {
      return;
    }

    splitPaymentOrderRefreshKeyRef.current = "";

    const nextParams = new URLSearchParams();
    const splitOrderId =
      orderData?.order_id ||
      orderId ||
      searchParams.get("order_id") ||
      storedSplitCheckoutContext.orderId ||
      storedSplitCheckoutContext.checkoutId;
    const cartId =
      searchParams.get("id") ||
      storedSplitCheckoutContext.cartId ||
      orderData?.cart_id ||
      orderData?.cartId ||
      orderData?.checkout_id ||
      orderData?.checkoutId ||
      orderData?.id ||
      "";
    const addressId =
      searchParams.get("address_id") ||
      storedSplitCheckoutContext.addressId ||
      getOrderAddressId(orderData);
    const billingAddressId =
      searchParams.get("billing_address_id") ||
      storedSplitCheckoutContext.billingAddressId ||
      addressId;
    const checkoutId =
      searchParams.get("checkout_id") ||
      storedSplitCheckoutContext.checkoutId ||
      cartId;
    const totalSplits =
      resolvedSplitTotal || splitPaymentOrderCardData.payments?.length || 0;
    const totalAmount =
      getNumericAmount(storedSplitCheckoutContext.totalAmount) ||
      getOrderTotalAmount(orderData);
    const remainingAmount = getSplitRemainingAmount(
      orderData,
      storedSplitCheckoutContext,
      totalSplits
    );

    nextParams.set("splitPay", "true");
    nextParams.set("resumeSplit", "true");

    if (cartId) {
      nextParams.set("id", cartId);
    }

    if (addressId) {
      nextParams.set("address_id", addressId);
    }

    if (billingAddressId) {
      nextParams.set("billing_address_id", billingAddressId);
    }

    if (splitOrderId) {
      nextParams.set("order_id", splitOrderId);
      nextParams.set("split_order_id", splitOrderId);
    }

    if (checkoutId) {
      nextParams.set("checkout_id", checkoutId);
    }

    if (totalSplits) {
      nextParams.set("total_splits", String(totalSplits));
    }

    if (remainingAmount) {
      nextParams.set("remaining_amount", String(remainingAmount));
    }

    if (totalAmount) {
      nextParams.set("total_amount", String(totalAmount));
    }

    const buyNow = searchParams.get("buy_now");
    if (buyNow) {
      nextParams.set("buy_now", buyNow);
    }

    navigate(`/cart/checkout?${nextParams.toString()}`);
  }, [
    isSplitPaymentTimedOut,
    navigate,
    orderData,
    orderId,
    searchParams,
    splitPaymentOrderCardData.payments?.length,
    storedSplitCheckoutContext,
    resolvedSplitTotal,
  ]);

  const handleContinueShopping = useCallback(() => {
    navigate(locale && locale !== "en" ? `/${locale}` : "/");
  }, [locale, navigate]);

  const showCancelledPage = useCallback(
    (reason = "") => {
      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("cancelled", "true");

      if (reason) {
        nextParams.set("cancelled_reason", reason);
        nextParams.set("timeout", "true");
      } else {
        nextParams.delete("cancelled_reason");
        nextParams.delete("timeout");
      }

      setSearchParams(nextParams, { replace: true });
      setSplitPaymentCancellationReason(reason);
      setShowSplitPaymentCancelled(true);
    },
    [searchParams, setSearchParams]
  );

  const handleSplitPaymentActionCapture = useCallback(
    (event) => {
      if (!isSplitPaymentTimedOut) {
        return;
      }

      const actionButton = event.target?.closest?.(
        [
          '[class*="split-payment-order-card__primaryButton___"]',
          '[class*="split-payment-order-card__secondaryButton___"]',
        ].join(",")
      );

      if (!actionButton) {
        return;
      }

      if (event.type === "keydown" && !["Enter", " "].includes(event.key)) {
        return;
      }

      event.preventDefault();
      event.stopPropagation();
    },
    [isSplitPaymentTimedOut]
  );

  const handleSplitPaymentTimerExpired = useCallback(
    async (isExpired) => {
      if (isExpired) {
        setIsSplitPaymentTimedOut(true);
      }

      const splitOrderId =
        orderData?.order_id ||
        orderId ||
        storedSplitCheckoutContext.orderId ||
        storedSplitCheckoutContext.checkoutId;

      if (!isExpired || !splitOrderId || splitPaymentTimeoutCheckRef.current) {
        return;
      }

      splitPaymentTimeoutCheckRef.current = true;

      const pollOrderAfterDelay = async (attempt = 0) => {
        if (attempt >= SPLIT_PAYMENT_TIMEOUT_POLL_ATTEMPTS) {
          return;
        }

        await delay(SPLIT_PAYMENT_TIMEOUT_POLL_DELAY_MS);

        try {
          const res = await fpi.executeGQL(ORDER_BY_ID, {
            orderId: splitOrderId,
          });
          const refreshedOrder = res?.data?.order;

          if (!refreshedOrder) {
            await pollOrderAfterDelay(attempt + 1);
            return;
          }

          setOrderData(refreshedOrder);

          if (hasInactiveSplitPaymentShipment(refreshedOrder)) {
            clearStoredSplitSession();
            setStoredSplitPay(false);
            setStoredSplitTotal(0);
            showCancelledPage(SPLIT_PAYMENT_CANCELLATION_REASON_TIMEOUT);
            return;
          }
        } catch (error) {
          // Continue polling; the next attempt may receive the updated order.
        }

        await pollOrderAfterDelay(attempt + 1);
      };

      await pollOrderAfterDelay();
    },
    [
      fpi,
      orderData?.order_id,
      orderId,
      showCancelledPage,
      storedSplitCheckoutContext.checkoutId,
      storedSplitCheckoutContext.orderId,
    ]
  );

  const fetchOrder = useCallback(() => {
    if (!orderId) {
      return;
    }

    const shouldDelayInitialSplitFetch =
      attempts === 0 &&
      (showSplitPaymentOrderCard ||
        isSplitCodOrderStatus ||
        isResumeSplitCodOrderStatus);
    const fetchDelay = shouldDelayInitialSplitFetch
      ? SPLIT_ORDER_FIRST_FETCH_DELAY_MS
      : ORDER_FETCH_DELAY_MS;

    setTimeout(() => {
      fpi
        .executeGQL(ORDER_BY_ID, { orderId })
        .then((res) => {
          const nextOrder = res?.data?.order;

          if (nextOrder && orderData === null) {
            const splitCodPaymentInfoCount =
              isSplitCodOrderStatus && !isCompletedSplitPaymentOrder
                ? getOrderPaymentInfos(nextOrder).length
                : 0;
            const shouldWaitForOnlineSplitCodPayment =
              isSplitCodOrderStatus &&
              !splitCodPaymentCreatedRef.current &&
              splitCodPaymentInfoCount === 0;
            const shouldContinueSplitCodPolling =
              isSplitCodOrderStatus &&
              splitCodPaymentCreatedRef.current &&
              !isSplitPaymentComplete(
                nextOrder,
                storedSplitCheckoutContext,
                resolvedSplitTotal
              );
            const shouldWaitForResumeSplitCodPayment =
              isResumeSplitCodOrderStatus &&
              !hasFinalCodPaymentCoveringOrderTotal(
                nextOrder,
                storedSplitCheckoutContext
              );

            if (
              shouldWaitForOnlineSplitCodPayment ||
              shouldContinueSplitCodPolling ||
              shouldWaitForResumeSplitCodPayment
            ) {
              setAttempts((prev) => prev + 1);
              return;
            }

            setOrderData(nextOrder);
            setShowPolling(false);
          } else {
            setAttempts((prev) => prev + 1);
          }
        })
        .catch(() => {
          // Error fetching order, increment attempts to retry
          setAttempts((prev) => prev + 1);
        });
    }, fetchDelay);
  }, [
    attempts,
    fpi,
    isCompletedSplitPaymentOrder,
    isResumeSplitCodOrderStatus,
    isSplitCodOrderStatus,
    orderData,
    orderId,
    resolvedSplitTotal,
    showSplitPaymentOrderCard,
    storedSplitCheckoutContext,
  ]);

  useEffect(() => {
    if (success === "true") {
      if (attempts < 5 && orderData === null) {
        fetchOrder();
      } else if (attempts >= 5) {
        setShowPolling(true);
      }
    }
  }, [success, attempts, fetchOrder, orderData]);

  useEffect(() => {
    if (
      success !== "true" ||
      !showSplitPaymentOrderCard ||
      !orderData?.order_id ||
      !orderId
    ) {
      return;
    }

    let isMounted = true;
    const currentTimeoutTime = getTransactionTimeoutTime(transactionTimeout);
    const refreshKey = `${location.key || location.search}:${orderId}:${splitPaymentCompletedCount}`;

    if (splitPaymentOrderRefreshKeyRef.current === refreshKey) {
      return;
    }

    splitPaymentOrderRefreshKeyRef.current = refreshKey;

    const refreshSplitOrderTimeout = async (attempt = 0) => {
      if (attempt > 0) {
        await delay(SPLIT_PAYMENT_TIMEOUT_POLL_DELAY_MS);
      }

      if (!isMounted) {
        return;
      }

      try {
        const res = await fpi.executeGQL(ORDER_BY_ID, { orderId });
        const refreshedOrder = res?.data?.order;

        if (!isMounted || !refreshedOrder) {
          return;
        }

        const refreshedTimeoutTime = getTransactionTimeoutTime(
          getOrderTransactionTimeout(refreshedOrder)
        );
        const hasFreshTimeout =
          refreshedTimeoutTime &&
          (!currentTimeoutTime || refreshedTimeoutTime > currentTimeoutTime);

        setOrderData(refreshedOrder);

        if (
          !hasFreshTimeout &&
          attempt + 1 < SPLIT_PAYMENT_TIMEOUT_POLL_ATTEMPTS
        ) {
          await refreshSplitOrderTimeout(attempt + 1);
        }
      } catch (error) {
        if (attempt + 1 < SPLIT_PAYMENT_TIMEOUT_POLL_ATTEMPTS) {
          await refreshSplitOrderTimeout(attempt + 1);
        }
      }
    };

    refreshSplitOrderTimeout();

    return () => {
      isMounted = false;
    };
  }, [
    fpi,
    location.key,
    location.search,
    orderData?.order_id,
    orderId,
    showSplitPaymentOrderCard,
    splitPaymentCompletedCount,
    success,
    transactionTimeout,
  ]);

  useEffect(() => {
    if (
      !orderId ||
      orderIdParam ||
      (!hasSplitPayParam && !isSplitCodOrderStatus)
    ) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("order_id", orderId);

    if (!nextParams.get("split_order_id")) {
      nextParams.set("split_order_id", orderId);
    }

    setSearchParams(nextParams, { replace: true });
  }, [
    hasSplitPayParam,
    isSplitCodOrderStatus,
    orderId,
    orderIdParam,
    searchParams,
    setSearchParams,
  ]);

  useEffect(() => {
    if (
      success !== "true" ||
      !isSplitCodOrderStatus ||
      !showSplitPaymentOrderCard ||
      !isServerConfirmedSplitPaymentOrder ||
      !orderData?.order_id ||
      isCompletedSplitPaymentOrder ||
      splitCodPaymentRequestRef.current
    ) {
      return;
    }

    const paymentInfos = getOrderPaymentInfos(orderData);

    if (!paymentInfos.length || paymentInfos.some(isCodPayment)) {
      return;
    }

    const splitOrderId =
      orderData?.order_id ||
      orderId ||
      searchParams.get("split_order_id") ||
      storedSplitCheckoutContext.orderId;
    const remainingCodAmount = getSplitCodRemainingAmount({
      orderData,
      searchParams,
      storedSplitCheckoutContext,
    });

    if (!splitOrderId || remainingCodAmount <= 0 || !fpi?.payment?.paySplit) {
      return;
    }

    splitCodPaymentRequestRef.current = true;
    setIsCreatingSplitCodPayment(true);

    fpi.payment
      .paySplit(
        getSplitCodPaymentPayload({
          amount: remainingCodAmount,
          orderId: splitOrderId,
        })
      )
      .then((response) => {
        if (!isSuccessfulSplitCodPaymentResponse(response)) {
          setShowPolling(true);
          return;
        }

        splitCodPaymentCreatedRef.current = true;
        setAttempts(0);
        setOrderData(null);
      })
      .catch(() => {
        setShowPolling(true);
      })
      .finally(() => {
        setIsCreatingSplitCodPayment(false);
      });
  }, [
    fpi,
    isCompletedSplitPaymentOrder,
    isServerConfirmedSplitPaymentOrder,
    isSplitCodOrderStatus,
    orderData,
    orderId,
    searchParams,
    showSplitPaymentOrderCard,
    storedSplitCheckoutContext,
    success,
  ]);

  useEffect(() => {
    if (success !== "true" || !storedSplitPay || hasSplitPayParam) {
      return;
    }

    const nextParams = new URLSearchParams(searchParams);
    nextParams.set("splitPay", "true");
    setSearchParams(nextParams, { replace: true });
  }, [
    hasSplitPayParam,
    searchParams,
    setSearchParams,
    storedSplitPay,
    success,
  ]);

  useEffect(() => {
    if (!hasSplitPayParam) {
      return;
    }

    clearStoredSplitPay();
    setStoredSplitPay(false);
    setStoredSplitTotal(getStoredSplitTotal());
  }, [hasSplitPayParam]);

  useEffect(() => {
    const paymentInfoCount = getOrderPaymentInfos(orderData).length;
    const hasSplitCheckoutContext =
      hasSplitPayParam || storedSplitPay || resolvedSplitTotal > 0;
    const hasAllSplitRows =
      resolvedSplitTotal > 0 && paymentInfoCount === resolvedSplitTotal;
    const hasCompletedSplitPayment =
      hasSplitCheckoutContext &&
      isSplitPaymentComplete(
        orderData,
        storedSplitCheckoutContext,
        resolvedSplitTotal
      );

    if (!hasAllSplitRows && !hasCompletedSplitPayment) {
      return;
    }

    clearStoredSplitSession();
    setStoredSplitPay(false);
    setStoredSplitTotal(0);
    fpi.custom.setValue("splitPay", false);
    fpi.custom.setValue("checkoutSplitPaymentSelected", false);
    fpi.custom.setValue("checkoutSplitPaymentAmount", "");
    fpi.custom.setValue("checkoutSplitPaymentOrderId", "");
    fpi.custom.setValue("checkoutSplitPaymentRemainingAmount", "");
    fpi.custom.setValue("checkoutSplitPaymentUseRemainingAmount", false);
  }, [
    fpi,
    hasSplitPayParam,
    orderData,
    resolvedSplitTotal,
    storedSplitCheckoutContext,
    storedSplitPay,
  ]);

  useEffect(() => {
    if (!success || success === "true") {
      return;
    }

    clearStoredSplitPay();
    clearStoredSplitTotal();
    setStoredSplitPay(false);
    setStoredSplitTotal(0);
  }, [success]);

  if (showSplitPaymentCancelled) {
    const cancellationTitle =
      splitPaymentCancellationReason ===
      SPLIT_PAYMENT_CANCELLATION_REASON_TIMEOUT
        ? "Order Cancelled Due To Timeout"
        : "Cancelled By Customer";

    return (
      <>
        {helmetEl}
        <div className="basePageContainer margin0auto">
          <SplitPaymentCancellationSuccess
            onContinueShopping={handleContinueShopping}
            title={cancellationTitle}
          />
        </div>
      </>
    );
  }

  const splitPaymentOrderCardWrapperClassName = [
    styles.splitPaymentOrderCardWrapper,
    isSplitPaymentTimedOut ? styles.splitPaymentOrderCardWrapperDisabled : "",
  ]
    .filter(Boolean)
    .join(" ");
  const splitCodOrderPaymentInfos =
    isSplitCodOrderStatus && orderData?.order_id
      ? getOrderPaymentInfos(orderData)
      : [];
  const hasSplitCodPaymentInfo = splitCodOrderPaymentInfos.some(isCodPayment);
  const shouldShowSplitCodCompletionLoader =
    success === "true" &&
    isSplitCodOrderStatus &&
    shouldShowSplitPaymentResumeCard &&
    !isCompletedSplitPaymentOrder &&
    !hasSplitCodPaymentInfo &&
    !showPolling &&
    (isCreatingSplitCodPayment ||
      (Boolean(fpi?.payment?.paySplit) && Boolean(orderData?.order_id)));

  if (shouldShowSplitCodCompletionLoader) {
    return (
      <>
        {helmetEl}
        <div className="basePageContainer margin0auto">
          <Modal
            isOpen={true}
            isCancelable={false}
            hideHeader={true}
            dataModalType="order-status"
          >
            <div className={styles.orderStatusModal}>
              <div className={styles.loader}></div>
              <p className={styles.title}>
                {t("resource.order.fetching_order_details")}
              </p>
              <p className={styles.message}>
                {t("resource.order.please_do_not_press_back_button")}
              </p>
            </div>
          </Modal>
        </div>
      </>
    );
  }

  if (
    shouldShowSplitPaymentResumeCard &&
    success === "true" &&
    orderData?.order_id
  ) {
    return (
      <>
        {helmetEl}
        <div
          className={splitPaymentOrderCardWrapperClassName}
          onClickCapture={handleSplitPaymentActionCapture}
          onKeyDownCapture={handleSplitPaymentActionCapture}
        >
          <SplitPaymentOrderCard
            onCancelOrder={cancelOrder}
            onProcessRemainingAmount={handleProcessRemainingAmount}
            orderId={orderData?.order_id}
            {...splitPaymentOrderCardData}
          />
          {displayTransactionTimeout && (
            <div className={styles.splitPaymentTimeoutRow}>
              <TimerIcon />
              <span>Pay Before:</span>
              <CountDown
                key={displayTransactionTimeout}
                customClassName={styles.splitPaymentCountdown}
                expiresAt={displayTransactionTimeout}
                hideIcon
                inline
                setLinkExpired={handleSplitPaymentTimerExpired}
              />
            </div>
          )}
        </div>
      </>
    );
  }

  // Success state - render sections with multiple canvases
  if (success === "true" && orderData?.order_id) {
    // Wait for page configuration to load
    if (
      !page?.value ||
      page.value !== "order-status" ||
      !sections ||
      sections.length === 0
    ) {
      return (
        <>
          {helmetEl}
          <div className="basePageContainer margin0auto">
            <div style={{ textAlign: "center", padding: "40px" }}>
              <Loader />
            </div>
          </div>
        </>
      );
    }
    return (
      <>
        {helmetEl}
        <div className="basePageContainer margin0auto">
          <div className={styles.orderStatusContainer}>
            {/* Header sections (full width) */}
            <div className={styles.headerSection}>
              <SectionRenderer
                sections={sections.filter(
                  (section) => section.canvas === "header"
                )}
                fpi={fpi}
                globalConfig={globalConfig}
                customProps={{
                  orderData,
                  isLoggedIn,
                  getGroupedShipmentBags,
                  showSplitPaymentBreakup: isCompletedSplitPaymentOrder,
                }}
              />
            </div>

            {/* Two column layout */}
            <div className={styles.mainContent}>
              {/* LEFT PANEL */}
              <div className={styles.leftPanel}>
                <SectionRenderer
                  sections={sections.filter(
                    (section) => section.canvas === "left_panel"
                  )}
                  fpi={fpi}
                  globalConfig={globalConfig}
                  customProps={{
                    orderData,
                    isLoggedIn,
                    getGroupedShipmentBags,
                    showSplitPaymentBreakup: isCompletedSplitPaymentOrder,
                  }}
                />
              </div>

              {/* RIGHT PANEL */}
              <div className={styles.rightPanel}>
                <SectionRenderer
                  sections={sections.filter(
                    (section) => section.canvas === "right_panel"
                  )}
                  fpi={fpi}
                  globalConfig={globalConfig}
                  customProps={{
                    orderData,
                    isLoggedIn,
                    getGroupedShipmentBags,
                    showSplitPaymentBreakup: isCompletedSplitPaymentOrder,
                  }}
                />
              </div>
            </div>
          </div>
        </div>
      </>
    );
  }

  // Polling state
  if (success === "true" && showPolling) {
    return (
      <>
        {helmetEl}
        <div className="basePageContainer margin0auto">
          <OrderPolling />
        </div>
      </>
    );
  }

  // Loading state - show order processing modal
  if (success === "true" && !orderData?.order_id && !showPolling) {
    return (
      <>
        {helmetEl}
        <div className="basePageContainer margin0auto">
          <Modal
            isOpen={true}
            isCancelable={false}
            hideHeader={true}
            dataModalType="order-status"
          >
            <div className={styles.orderStatusModal}>
              <div className={styles.loader}></div>
              <p className={styles.title}>
                {t("resource.order.fetching_order_details")}
              </p>
              <p className={styles.message}>
                {t("resource.order.please_do_not_press_back_button")}
              </p>
            </div>
          </Modal>
        </div>
      </>
    );
  }

  // Failure state
  return (
    <>
      {helmetEl}
      <div className="basePageContainer margin0auto">
        <div style={{ textAlign: "center", padding: "40px" }}>
          <img src={empty} alt="Order Failed" style={{ maxWidth: "300px" }} />
          <h2>We couldn’t load your order details</h2>
          <p>Please place an order to view your order status.</p>
          <button
            onClick={() => navigate("/cart/bag")}
            style={{
              marginTop: "20px",
              padding: "10px 20px",
              background: "#000",
              color: "#fff",
              border: "none",
              borderRadius: "4px",
              cursor: "pointer",
            }}
          >
            GO TO CART
          </button>
        </div>
      </div>
    </>
  );
}

// Export 3 canvas definitions (like checkout)
export const sections = JSON.stringify([
  {
    canvas: {
      value: "header",
      label: "Header Section",
    },
    attributes: {
      page: "order-status",
    },
  },
  {
    canvas: {
      value: "left_panel",
      label: "Left Panel (Shipments)",
    },
    attributes: {
      page: "order-status",
    },
  },
  {
    canvas: {
      value: "right_panel",
      label: "Right Panel (Sidebar)",
    },
    attributes: {
      page: "order-status",
    },
  },
]);

export default OrderStatus;
