import React, { useState } from "react";
import {
  useGlobalTranslation,
  useGlobalStore,
  useFPI,
  useNavigate,
} from "fdk-core/utils";
import { useLocation } from "react-router-dom";
import styles from "./styles/order-shipment.less";
import { ORDER_BY_ID } from "../../queries/checkoutQuery";
import CancelOrderModal from "@gofynd/theme-template/components/cancel-order-modal/cancel-order-modal";
import "@gofynd/theme-template/components/cancel-order-modal/cancel-order-modal.css";
import {
  formatLocale,
  getProductImgAspectRatio,
  getResponsiveImageBaseUrl,
  getResponsiveImageSrcSet,
} from "../../helper/utils";
import { useSnackbar } from "../../helper/hooks";
import useOrderPending from "../../page-layouts/order-pending/useOrderPending";
import RefundToSourceIcon from "../../assets/images/exchange.svg";

const ORDER_IMAGE_WIDTH = 200;

function normalizeIdentifier(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[_-]+/g, " ")
    .trim();
}

function isSplitPaymentPendingShipment(shipment) {
  const status = normalizeIdentifier(
    `${shipment?.shipment_status?.value || ""} ${
      shipment?.shipment_status?.title || ""
    }`
  );

  return (
    status.includes("split payment pending") ||
    (status.includes("split") &&
      status.includes("payment") &&
      status.includes("pending"))
  );
}

function getNumericAmount(value) {
  const amount = Number(String(value ?? "").replace(/[^\d.]/g, ""));

  return Number.isFinite(amount) ? amount : 0;
}

function getOrderBreakupItem(orderData, matchers = []) {
  const normalizedMatchers = matchers.map(normalizeIdentifier);

  return orderData?.breakup_values?.find((item) => {
    const identifiers = [item?.key, item?.name, item?.display].map(
      normalizeIdentifier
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

function isCompletedPayment(paymentInfo) {
  const status = normalizeIdentifier(paymentInfo?.status);

  return ["paid", "success", "successful", "complete", "completed"].includes(
    status
  );
}

function getOrderTotalAmount(orderData) {
  const shipmentTotal = (orderData?.shipments || []).reduce(
    (total, shipment) =>
      total +
      (Number(shipment?.prices?.price_effective) ||
        Number(shipment?.total_details?.total_price) ||
        0),
    0
  );

  if (shipmentTotal) {
    return shipmentTotal;
  }

  const totalBreakup = getOrderBreakupItem(orderData, ["total"]);

  if (totalBreakup?.value !== undefined && totalBreakup?.value !== null) {
    return Number(totalBreakup.value) || 0;
  }

  return getOrderPaymentInfos(orderData).reduce(
    (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
    0
  );
}

function getOrderPaidAmount(orderData) {
  const pricePaidAmount = (orderData?.shipments || []).reduce(
    (total, shipment) => total + (Number(shipment?.prices?.amount_paid) || 0),
    0
  );

  if (pricePaidAmount) {
    return pricePaidAmount;
  }

  return getOrderPaymentInfos(orderData)
    .filter(isCompletedPayment)
    .reduce(
      (total, paymentInfo) => total + (Number(paymentInfo?.amount) || 0),
      0
    );
}

function getObjectValue(source, keys = []) {
  if (!source || typeof source !== "object") {
    return undefined;
  }

  const normalizedKeys = keys.map(normalizeIdentifier);
  const matchedKey = Object.keys(source).find((key) =>
    normalizedKeys.includes(normalizeIdentifier(key))
  );

  return matchedKey ? source[matchedKey] : undefined;
}

function getSplitTotalCount(orderData) {
  const sources = [
    orderData,
    orderData?.meta,
    orderData?.custom_meta,
    ...(orderData?.shipments || []).flatMap((shipment) => [
      shipment,
      shipment?.meta,
      shipment?.custom_meta,
      shipment?.payment,
    ]),
  ];
  const splitCount = sources
    .map((source) =>
      getNumericAmount(
        getObjectValue(source, [
          "total_splits",
          "total_splits_allowed",
          "split_count",
          "splitCount",
        ])
      )
    )
    .find((value) => value > 0);

  if (splitCount) {
    return splitCount;
  }

  const paymentInfoCount = getOrderPaymentInfos(orderData).length;

  return paymentInfoCount ? paymentInfoCount + 1 : 0;
}

function getSplitRemainingAmount(orderData) {
  const sources = [
    orderData,
    orderData?.meta,
    orderData?.custom_meta,
    ...(orderData?.shipments || []).flatMap((shipment) => [
      shipment,
      shipment?.meta,
      shipment?.custom_meta,
      shipment?.payment,
    ]),
  ];
  const responseRemainingAmount = sources
    .map((source) =>
      getNumericAmount(getObjectValue(source, ["remaining_amount"]))
    )
    .find((value) => value > 0);

  if (responseRemainingAmount) {
    return responseRemainingAmount;
  }

  return Math.max(
    getOrderTotalAmount(orderData) - getOrderPaidAmount(orderData),
    0
  );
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

function OrderShipment({
  orderInfo,
  onBuyAgainClick = () => {},
  isBuyAgainEligible,
  globalConfig,
}) {
  const fpi = useFPI();
  const { language, countryCode } = useGlobalStore(fpi.getters.i18N_DETAILS);
  const locale = language?.locale;
  const { t } = useGlobalTranslation("translation");
  const { showSnackbar } = useSnackbar();
  const navigate = useNavigate();
  const location = useLocation();
  const [resumingShipmentId, setResumingShipmentId] = useState("");
  const [isCancelPaymentModalOpen, setIsCancelPaymentModalOpen] =
    useState(false);
  const { cancelOrder, isCancellingOrder } = useOrderPending({
    orderData: orderInfo,
  });

  const convertUTCDateToLocalDate = (date, format) => {
    if (!format) {
      format = {
        weekday: "long",
        month: "long",
        day: "numeric",
        year: "numeric",
        hour: "numeric",
        minute: "numeric",
        hour12: true,
      };
    }
    const utcDate = new Date(date);
    const browserTimezone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    const options = {
      ...format,
      timeZone: browserTimezone,
    };
    const formattedDate = utcDate
      .toLocaleString(formatLocale(locale, countryCode), options)
      .replace(" at ", ", ");
    return formattedDate;
  };

  const getTime = (time) => {
    return convertUTCDateToLocalDate(time);
  };

  const navigateToShipment = (shipment) => {
    let link = "";
    if (isBuyAgainEligible) {
      link = `/profile/orders/shipment/${shipment.shipment_id}`;
      // Track navigation source for highlighting correct menu item
      // Check if we're coming from "My Returns" page (status=4)
      try {
        if (location.search.includes("status=4")) {
          sessionStorage.setItem("orderDetailsSource", "returns");
        } else {
          sessionStorage.setItem("orderDetailsSource", "orders");
        }
      } catch (e) {
        // sessionStorage not available, ignore
      }
    } else {
      link = `/order-tracking/${orderInfo.order_id}/${shipment.shipment_id}`;
    }
    navigate(link);
  };

  const getBrandName = (bags) => {
    if (bags && bags.length > 0 && bags[0]?.item?.brand?.name) {
      return bags[0].item.brand.name;
    }
    return "";
  };

  const getTotalItems = (bags) => {
    return bags?.length || 0;
  };

  const getTotalQuantity = (bags) => {
    if (!bags || bags.length === 0) return 0;
    return bags.reduce((total, bag) => total + (bag.quantity || 0), 0);
  };
  const imageRadiusStyle = {
    "--orderImageAspectRatio": getProductImgAspectRatio(globalConfig),
    ...(globalConfig?.["item-image-border-radius"] != null
      ? {
          "--itemImageRadius": `${globalConfig["item-image-border-radius"]}px`,
        }
      : {}),
  };

  const splitPaymentPendingShipment = orderInfo?.shipments?.find(
    isSplitPaymentPendingShipment
  );
  const isProcessRemainingAmountLoading =
    resumingShipmentId ===
    (splitPaymentPendingShipment?.shipment_id || orderInfo?.order_id);

  const handleProcessRemainingAmount = async (event, shipment) => {
    event.stopPropagation();

    const orderId = orderInfo?.order_id || shipment?.order_id;

    if (!orderId) {
      showSnackbar("Unable to process remaining amount right now", "error");
      return;
    }

    setResumingShipmentId(shipment?.shipment_id || orderId);

    try {
      const res = await fpi.executeGQL(ORDER_BY_ID, { orderId });
      const orderData = res?.data?.order || orderInfo || {};
      const remainingAmount = getSplitRemainingAmount(orderData);
      const totalAmount = getOrderTotalAmount(orderData);
      const totalSplits = getSplitTotalCount(orderData);
      const addressId = getOrderAddressId(orderData);
      const checkoutId =
        orderData?.checkout_id ||
        orderData?.checkoutId ||
        orderData?.cart_id ||
        orderData?.cartId ||
        orderId;
      const cartId =
        orderData?.cart_id ||
        orderData?.cartId ||
        orderData?.checkout_id ||
        orderData?.checkoutId ||
        checkoutId;
      const params = new URLSearchParams({
        resumeSplit: "true",
        splitPay: "true",
        order_id: orderId,
        split_order_id: orderId,
      });
      const setOptionalParam = (key, value) => {
        if (value !== undefined && value !== null && String(value).trim()) {
          params.set(key, String(value));
        }
      };

      setOptionalParam("id", cartId);
      setOptionalParam("checkout_id", checkoutId);
      setOptionalParam("address_id", addressId);
      setOptionalParam("billing_address_id", addressId);
      setOptionalParam("remaining_amount", remainingAmount);
      setOptionalParam("total_amount", totalAmount);
      setOptionalParam("total_splits", totalSplits);

      navigate(`/cart/checkout?${params.toString()}`);
    } catch (error) {
      showSnackbar("Unable to process remaining amount right now", "error");
    } finally {
      setResumingShipmentId("");
    }
  };

  const handleCancelPaymentClick = (event) => {
    event.stopPropagation();
    setIsCancelPaymentModalOpen(true);
  };

  const handleCancelPaymentConfirm = async () => {
    try {
      await cancelOrder();
      setIsCancelPaymentModalOpen(false);
    } catch (error) {
      // useOrderPending owns the user-facing snackbar.
    }
  };

  return (
    <div className={styles.orderWrapper}>
      <div className={styles.orderCard}>
        {/* Order Header */}
        <div className={styles.orderCardHeader}>
          <div className={styles.orderInfo}>
            <h3 className={styles.orderId}>{orderInfo.order_id}</h3>
            <p className={styles.orderDate}>
              {getTime(orderInfo.order_created_ts)}
            </p>
          </div>
          {splitPaymentPendingShipment && (
            <div className={styles.splitPaymentActions}>
              <button
                className={styles.cancelPaymentButton}
                disabled={isCancellingOrder}
                onClick={handleCancelPaymentClick}
                type="button"
              >
                Cancel Payment
              </button>
              <button
                className={styles.processRemainingButton}
                disabled={isProcessRemainingAmountLoading}
                onClick={(event) =>
                  handleProcessRemainingAmount(
                    event,
                    splitPaymentPendingShipment
                  )
                }
                type="button"
              >
                {isProcessRemainingAmountLoading
                  ? "Processing..."
                  : "Retry Payment"}
              </button>
            </div>
          )}
        </div>

        {/* Product Details - Always Visible */}
        <div className={styles.productsContainer}>
          {orderInfo?.shipments?.map((shipment) => {
            const productImage = shipment?.bags?.[0]?.item?.image?.[0] || "";
            const finalProductImage = getResponsiveImageBaseUrl(
              productImage,
              ORDER_IMAGE_WIDTH
            );
            const finalProductImageSrcSet =
              getResponsiveImageSrcSet(productImage);

            const brandName = getBrandName(shipment?.bags);
            const totalItems = getTotalItems(shipment?.bags);
            const totalQuantity = getTotalQuantity(shipment?.bags);
            const statusTitle = shipment?.shipment_status?.title || "";
            const exchangeShipmentTag = shipment?.meta?.shipment_tags?.find(
              (tag) => tag?.slug === "exchange"
            )?.display_text;

            return (
              <div
                key={shipment.shipment_id}
                className={styles.productSection}
                onClick={() => navigateToShipment(shipment)}
              >
                {/* Product Image */}
                <div className={styles.productImage} style={imageRadiusStyle}>
                  <img
                    src={finalProductImage}
                    srcSet={finalProductImageSrcSet}
                    sizes="(max-width: 768px) 80px, 100px"
                    alt={brandName}
                    className={
                      globalConfig?.img_fill
                        ? styles.imageCover
                        : styles.imageContain
                    }
                  />
                </div>

                {/* Product Details */}
                <div className={styles.productDetails}>
                  <p className={styles.brandName}>{brandName}</p>
                  <p className={styles.shipmentId}>
                    {t("resource.order.shipment_label", {
                      defaultValue: "Shipment",
                    })}
                    : {shipment.shipment_id}
                    {exchangeShipmentTag && (
                      <div className={styles.exchangeBadge}>
                        <RefundToSourceIcon />
                        <span className={styles.statusText}>Exchange</span>
                      </div>
                    )}
                  </p>
                  <div className={styles.productMeta}>
                    <span className={styles.metaText}>
                      {totalItems}{" "}
                      {t("resource.common.item_simple_text", {
                        defaultValue: "Item",
                      })}
                    </span>
                    <span className={styles.metaDivider}>|</span>
                    <span className={styles.metaText}>
                      {totalQuantity}{" "}
                      {t("resource.common.piece", { defaultValue: "Piece" })}
                    </span>
                  </div>

                  <div className={styles.statusBadge}>
                    <span className={styles.statusText}>{statusTitle}</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
      <CancelOrderModal
        confirmLabel={isCancellingOrder ? "Cancelling..." : "yes"}
        isOpen={isCancelPaymentModalOpen}
        onClose={() => setIsCancelPaymentModalOpen(false)}
        onConfirm={handleCancelPaymentConfirm}
      />
    </div>
  );
}

export default OrderShipment;
