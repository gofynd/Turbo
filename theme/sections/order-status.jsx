import React from "react";
import { useFPI, useGlobalTranslation, useGlobalStore } from "fdk-core/utils";
import { FDKLink, BlockRenderer } from "fdk-core/components";
import { BagImage } from "@gofynd/theme-template/components/bag/bag";
import Accordion from "@gofynd/theme-template/components/accordion/accordion";
import CartGiftItem from "@gofynd/theme-template/pages/order-status/components/cart-gift-item/cart-gift-item";
import PriceBreakup from "@gofynd/theme-template/components/price-breakup/price-breakup";
import FyButton from "@gofynd/theme-template/components/core/fy-button/fy-button";
import "@gofynd/theme-template/components/core/fy-button/fy-button.css";
import "@gofynd/theme-template/components/bag/bag.css";
import "@gofynd/theme-template/components/accordion/accordion.css";
import "@gofynd/theme-template/components/price-breakup/price-breakup.css";
import "@gofynd/theme-template/pages/order-status/components/cart-gift-item/cart-gift-item.css";
import TrueCheckIcon from "../assets/images/true-check.svg";
import {
  numberWithCommas,
  getProductImgAspectRatio,
  convertUTCDateToLocalDate,
  formatLocale,
  translateDynamicLabel,
  getAddressStr,
  priceFormatCurrencySymbol,
  currencyFormat,
  getGroupedShipmentBags,
  transformDisplayToAccordionContent,
} from "../helper/utils";
import styles from "../styles/order-status.less";

// Order Header Component
function OrderHeader({ orderData, isLoggedIn, locale, countryCode, t }) {
  const getOrderLink = () => {
    const basePath = isLoggedIn
      ? "/profile/orders/"
      : `/order-tracking/${orderData?.order_id}`;
    return locale && locale !== "en" ? `/${locale}${basePath}` : basePath;
  };

  return (
    <div className={styles.orderStatus}>
      <div>
        <TrueCheckIcon />
      </div>
      <div className={styles.orderConfirmed}>
        {t("resource.order.order_confirmed_caps")}
      </div>
      <div className={styles.successMsg}>
        {t("resource.order.order_success")}
      </div>
      <div className={styles.orderId}>
        {t("resource.order.order_id_caps")} {": "}{" "}
        <span>{orderData.order_id}</span>
      </div>
      <div className={styles.orderTime}>
        {t("resource.order.placed_on")} {": "}
        <span>
          {convertUTCDateToLocalDate(
            orderData.order_created_ts || orderData.order_created_time,
            "",
            formatLocale(locale, countryCode, true)
          )}
        </span>
      </div>
      <div className={styles.trackOrderBtn}>
        <FDKLink to={getOrderLink()}>
          <FyButton
            type="button"
            variant="outlined"
            className={styles.trackOrderButton}
          >
            {t("resource.order.track_order_caps")}
          </FyButton>
        </FDKLink>
        <FDKLink to={locale && locale !== "en" ? `/${locale}` : "/"}>
          <FyButton
            variant="contained"
            color="primary"
            type="button"
            className={styles.continueShoppingButton}
          >
            {t("resource.common.continue_shopping")}
          </FyButton>
        </FDKLink>
      </div>
    </div>
  );
}

// Shipment List Component
function ShipmentList({
  orderData,
  isLoggedIn,
  locale,
  countryCode,
  getGroupedShipmentBags,
  globalConfig,
  t,
}) {
  const getOrderLink = () => {
    const basePath = isLoggedIn
      ? "/profile/orders/"
      : `/order-tracking/${orderData?.order_id}`;
    return locale && locale !== "en" ? `/${locale}${basePath}` : basePath;
  };

  return (
    <div className={`${styles.shipmentList} fontBody`}>
      {orderData?.shipments?.map((shipment, index) => (
        <ShipmentItem
          key={index}
          shipment={shipment}
          index={index}
          shipmentLength={orderData?.shipments?.length}
          orderLink={getOrderLink()}
          getGroupedShipmentBags={getGroupedShipmentBags}
          globalConfig={globalConfig}
          locale={locale}
          countryCode={countryCode}
          t={t}
        />
      ))}
    </div>
  );
}

function ShipmentItem({
  shipment,
  index,
  shipmentLength,
  orderLink,
  getGroupedShipmentBags,
  globalConfig,
  locale,
  countryCode,
  t,
}) {
  const { bags: getBags, bundleGroups } = React.useMemo(
    () => getGroupedShipmentBags(shipment?.bags, { includePromoBags: false }),
    [shipment?.bags, getGroupedShipmentBags]
  );

  const isShipmentCancelled = shipment?.shipment_status?.value === "cancelled";

  return (
    <div className={styles.shipmentItem}>
      <div className={styles.shipmentItemHead}>
        <div>
          <p className={styles.shipmentNumber}>
            {`${t("resource.common.shipment")} ${index + 1} / ${shipmentLength}`}
          </p>
          <h5 style={{ marginTop: "8px" }}>{shipment?.shipment_id}</h5>
        </div>
        <div
          className={styles.statusWrapper}
          style={{
            ...(isShipmentCancelled && {
              background: shipment?.shipment_status?.hex_code,
              color: "#fff",
            }),
          }}
        >
          {t("resource.order.status")}:{" "}
          <span>{shipment?.shipment_status?.title}</span>
        </div>
        <div
          className={styles.statusWrapperMobile}
          style={{
            ...(isShipmentCancelled && {
              background: shipment?.shipment_status?.hex_code,
              color: "#fff",
            }),
          }}
        >
          {shipment?.shipment_status?.title}
        </div>
      </div>
      <div className={styles.shipmentItemItemsData}>
        {getBags?.map((item, idx) => (
          <div key={idx} className={styles.shipmentProdItemWrapper}>
            <ProductItem
              product={item}
              orderLink={orderLink}
              bundleGroups={bundleGroups}
              globalConfig={globalConfig}
              locale={locale}
              countryCode={countryCode}
              t={t}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

function ProductItem({
  product,
  orderLink,
  bundleGroups,
  globalConfig,
  locale,
  countryCode,
  t,
}) {
  const bundleGroupId = product?.bundle_details?.bundle_group_id;
  const aspectRatio = getProductImgAspectRatio(globalConfig);
  const isBundleItem =
    product?.bundle_details?.bundle_group_id &&
    bundleGroups &&
    bundleGroups[product?.bundle_details?.bundle_group_id]?.length > 0;
  const rawCustomizationOptions =
    // eslint-disable-next-line dot-notation
    product?.meta?.["_custom_json"]?.["_display"] || [];

  const accordionContent = React.useMemo(
    () => transformDisplayToAccordionContent(rawCustomizationOptions),
    [rawCustomizationOptions]
  );

  const [items, setItems] = React.useState([
    {
      title: "Customization",
      content: accordionContent,
      open: false,
    },
  ]);

  // Update items when accordionContent changes
  React.useEffect(() => {
    setItems((prev) => [
      {
        ...prev[0],
        content: accordionContent,
      },
    ]);
  }, [accordionContent]);

  const handleItemClick = (index) => {
    setItems((prevItems) => {
      const updatedItems = [...prevItems];
      updatedItems[index] = {
        ...updatedItems[index],
        open: !updatedItems[index].open,
      };
      return updatedItems;
    });
  };

  const { name, brand, size, itemQty, markedPrice, effectivePrice } =
    React.useMemo(() => {
      if (isBundleItem) {
        const bundleBags = bundleGroups[bundleGroupId] || [];

        const totalEffectivePrice = bundleBags.reduce((sum, bag) => {
          const isAggregated =
            bag?.bundle_details?.is_base &&
            bag?.prices?.price_effective >
              (bag?.financial_breakup?.[0]?.price_effective ||
                bag?.prices?.price_effective);

          if (isAggregated) {
            return sum + (bag?.financial_breakup?.[0]?.price_effective || 0);
          }

          return sum + (bag?.prices?.price_effective || 0);
        }, 0);

        const totalMarkedPrice = bundleBags.reduce((sum, bag) => {
          const isAggregated =
            bag?.bundle_details?.is_base &&
            bag?.prices?.price_marked >
              (bag?.financial_breakup?.[0]?.price_marked ||
                bag?.prices?.price_marked);

          if (isAggregated) {
            return sum + (bag?.financial_breakup?.[0]?.price_marked || 0);
          }

          return sum + (bag?.prices?.price_marked || 0);
        }, 0);

        return {
          name: product?.bundle_details?.name,
          brand: "",
          size: "",
          itemQty: product?.bundle_details?.bundle_count,
          markedPrice: totalMarkedPrice,
          effectivePrice: totalEffectivePrice,
        };
      }
      return {
        name: product?.item?.name,
        brand: product?.item?.brand?.name,
        size: product?.item?.size,
        itemQty: product?.quantity,
        markedPrice: product?.prices?.price_marked,
        effectivePrice: product?.prices?.price_effective,
      };
    }, [product, isBundleItem, bundleGroups, bundleGroupId]);

  const getGiftItem = React.useMemo(() => {
    const bagItem = { ...product };
    if (bagItem.applied_promos) {
      // Sanitize applied_promos to ensure item_images_url has valid values
      bagItem.promotions_applied = bagItem.applied_promos.map((promo) => ({
        ...promo,
        applied_free_articles: promo?.applied_free_articles?.map((article) => ({
          ...article,
          free_gift_item_details: article?.free_gift_item_details
            ? {
                ...article.free_gift_item_details,
                // Ensure item_images_url is an array with valid strings
                item_images_url:
                  article.free_gift_item_details.item_images_url?.filter(
                    (url) => url && typeof url === "string"
                  ) || [],
              }
            : article?.free_gift_item_details,
        })),
      }));
      delete bagItem.applied_promos;
    }
    return bagItem;
  }, [product]);
  const imageRadiusStyle =
    globalConfig?.["item-image-border-radius"] != null
      ? {
          "--itemImageRadius": `${globalConfig["item-image-border-radius"]}px`,
        }
      : undefined;

  return (
    <FDKLink to={orderLink}>
      <div className={styles.shipmentProdItem}>
        <div
          className={styles.prodImg}
          style={imageRadiusStyle}
        >
          <BagImage
            bag={product}
            isBundle={isBundleItem}
            aspectRatio={aspectRatio}
            isImageFill={globalConfig?.img_fill}
          />
        </div>
        <div className={styles.prodItemData}>
          <div className={styles.productDetails}>
            {brand && <div className={styles.brandName}>{brand}</div>}
            <div className={styles.productName} title={name}>
              {name}
            </div>
            <div className={styles.sizeInfo}>
              <div className={styles.sizeQuantity}>
                {size && (
                  <div className={styles.size}>
                    {t("resource.common.size")}: &nbsp;{size}
                  </div>
                )}
                <div className={styles.sizeQuantity}>
                  {t("resource.common.qty")}:&nbsp;{itemQty}
                </div>
              </div>
            </div>
            <div className={styles.paymentInfo}>
              {effectivePrice > 0 && (
                <div className={styles.effectivePrice}>
                  {currencyFormat(
                    effectivePrice,
                    product?.prices?.currency_symbol,
                    formatLocale(locale, countryCode, true)
                  )}
                </div>
              )}
              {markedPrice > 0 && effectivePrice !== markedPrice && (
                <div className={styles.markedPrice}>
                  {currencyFormat(
                    markedPrice,
                    product?.prices?.currency_symbol,
                    formatLocale(locale, countryCode, true)
                  )}
                </div>
              )}
              {markedPrice > 0 && markedPrice > effectivePrice && (
                <div className={styles.discount}>
                  {Math.round(
                    ((markedPrice - effectivePrice) / markedPrice) * 100
                  )}
                  % OFF
                </div>
              )}
            </div>
            {accordionContent.length > 0 && (
              <div className={styles.productCustomizationContainer}>
                <Accordion
                  key={`${product.shipment_id}`}
                  items={items}
                  onItemClick={handleItemClick}
                />
              </div>
            )}
            {product?.meta?.gift_card?.is_gift_applied && (
              <div className={styles["gift-wrap"]}>
                <input
                  type="checkbox"
                  id={product.id}
                  disabled={product}
                  checked={product?.meta?.gift_card?.is_gift_applied}
                />
                <label htmlFor={product?.id}>
                  {t("resource.order.gift_wrap_added")}
                </label>
              </div>
            )}
            {getGiftItem?.promotions_applied?.length > 0 && (
              <div className={styles["desktop-free-gift"]}>
                <CartGiftItem bagItem={getGiftItem}></CartGiftItem>
              </div>
            )}
          </div>
        </div>
      </div>
      {getGiftItem?.promotions_applied?.length > 0 && (
        <div className={styles["mobile-free-gift"]}>
          <CartGiftItem bagItem={getGiftItem}></CartGiftItem>
        </div>
      )}
    </FDKLink>
  );
}

// Price Breakup Component
function getOrderItemCount(orderData) {
  return orderData?.shipments?.reduce((total, ship) => {
    total += ship.bags.length;
    return total;
  }, 0);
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

function shouldShowSplitBreakupPayment(paymentInfo) {
  return (
    isCompletedPayment(paymentInfo) ||
    (isCodPayment(paymentInfo) && isUnpaidPayment(paymentInfo))
  );
}

function getMergedPaymentInfos(orderData) {
  const paymentModeMap = {};

  getOrderPaymentInfos(orderData).forEach((paymentInfo) => {
    const modeKey =
      paymentInfo?.mode ||
      paymentInfo?.mop ||
      paymentInfo?.display_name ||
      "OTHER";

    if (!paymentModeMap[modeKey]) {
      paymentModeMap[modeKey] = {
        ...paymentInfo,
        amount: Number(paymentInfo?.amount) || 0,
      };
      return;
    }

    paymentModeMap[modeKey].amount += Number(paymentInfo?.amount) || 0;
  });

  return Object.values(paymentModeMap);
}

function getOrderCurrency(orderData) {
  return {
    code:
      orderData?.breakup_values?.find((item) => item?.currency_code)
        ?.currency_code ||
      orderData?.shipments?.find((shipment) => shipment?.prices?.currency_code)
        ?.prices?.currency_code,
    symbol:
      orderData?.breakup_values?.find((item) => item?.currency_symbol)
        ?.currency_symbol ||
      orderData?.shipments?.find(
        (shipment) => shipment?.prices?.currency_symbol
      )?.prices?.currency_symbol,
  };
}

function getSplitOrderPriceSummary(orderData) {
  const priceSummary = getOrderPriceSummary(orderData);
  const payments = getOrderPaymentInfos(orderData).filter(
    shouldShowSplitBreakupPayment
  );
  const paidAmount = payments
    .filter(isCompletedPayment)
    .reduce(
      (total, paymentInfo) => total + (Number(paymentInfo.amount) || 0),
      0
    );
  const amountToCollect = payments
    .filter(
      (paymentInfo) => isCodPayment(paymentInfo) && isUnpaidPayment(paymentInfo)
    )
    .reduce(
      (total, paymentInfo) => total + (Number(paymentInfo.amount) || 0),
      0
    );
  const amountPaid =
    paidAmount ||
    (amountToCollect ? 0 : priceSummary.amountPaid) ||
    payments.reduce(
      (total, paymentInfo) => total + (Number(paymentInfo.amount) || 0),
      0
    );

  return {
    amountPaid,
    amountToCollect,
    payments,
  };
}

function isTotalBreakupItem(item) {
  return item?.key === "total" || item?.name === "total";
}

function getVisibleOrderBreakupValues(orderData) {
  const breakUpValues = Array.isArray(orderData?.breakup_values)
    ? orderData.breakup_values
    : [];
  const visibleBreakUpValues = breakUpValues.filter(
    (item) => Number(item?.value) !== 0
  );
  const totalValue = visibleBreakUpValues.filter(isTotalBreakupItem);
  const restValues = visibleBreakUpValues.filter(
    (item) => !isTotalBreakupItem(item)
  );

  return [...restValues, ...totalValue];
}

function formatOrderBreakupAmount(item, orderData, locale, countryCode) {
  const { code, symbol } = getOrderCurrency(orderData);

  return priceFormatCurrencySymbol(
    item?.currency_symbol || symbol,
    item?.value,
    formatLocale(locale, countryCode, true),
    item?.currency_code || code,
    true
  );
}

function getPaymentMethodLabel(paymentInfo, t) {
  return translateDynamicLabel(
    paymentInfo?.display_name || paymentInfo?.mop || paymentInfo?.mode || "",
    t
  );
}

function formatOrderAmount(value, orderData, locale, countryCode) {
  const { code, symbol } = getOrderCurrency(orderData);

  return priceFormatCurrencySymbol(
    symbol,
    value,
    formatLocale(locale, countryCode, true),
    code,
    true
  );
}

function OrderSplitPaidPriceBreakup({ orderData, locale, countryCode, t }) {
  const { amountPaid, amountToCollect, payments } =
    getSplitOrderPriceSummary(orderData);
  const itemCount = getOrderItemCount(orderData);
  const breakUpValues = getVisibleOrderBreakupValues(orderData);

  return (
    <div className={`${styles.splitPaidPriceSummary} fontBody`}>
      <div className={styles.splitPaidPriceSummaryHeading}>
        <span>{t("resource.common.price_summary")}</span>
        <span>{`( ${itemCount} ${
          itemCount > 1
            ? t("resource.common.items_caps_plural")
            : t("resource.common.items_caps_singular")
        } )`}</span>
      </div>

      {breakUpValues.map((item) => {
        const isTotalRow = isTotalBreakupItem(item);

        return (
          <div
            className={`${styles.splitPaidPriceSummaryItem} ${
              isTotalRow ? styles.splitPaidPriceSummaryTotalItem : ""
            }`}
            key={item?.key || item?.name || item?.display}
          >
            <span>{translateDynamicLabel(item?.display, t)}</span>
            <span
              className={
                Number(item?.value) < 0 ? styles.splitPaidDiscount : ""
              }
            >
              {formatOrderBreakupAmount(item, orderData, locale, countryCode)}
            </span>
          </div>
        );
      })}

      <div className={styles.splitPaidAsDivider}>
        <span />
        <span>Paid as</span>
        <span />
      </div>

      {payments.map((paymentInfo, index) => {
        const methodLabel = getPaymentMethodLabel(paymentInfo, t);
        const isCollectOnDelivery =
          isCodPayment(paymentInfo) && isUnpaidPayment(paymentInfo);

        return (
          <div
            className={styles.splitPaidPriceSummaryItem}
            key={`${paymentInfo?.mode || methodLabel}-${index}`}
          >
            <span>
              {`Payment ${index + 1}${methodLabel ? ` (${methodLabel})` : ""}`}
            </span>
            <span
              className={
                isCollectOnDelivery
                  ? styles.splitCodCollectionAmount
                  : styles.splitPaidDiscount
              }
            >
              {formatOrderAmount(
                isCollectOnDelivery
                  ? Number(paymentInfo.amount) || 0
                  : -Math.abs(Number(paymentInfo.amount) || 0),
                orderData,
                locale,
                countryCode
              )}
            </span>
          </div>
        );
      })}

      <div className={styles.splitPaidAmountPaidRow}>
        <span>Amount Paid</span>
        <span>
          {formatOrderAmount(amountPaid, orderData, locale, countryCode)}
        </span>
      </div>

      {/* {amountToCollect > 0 && (
        <div className={styles.splitPaidAmountPaidRow}>
          <span>Amount to be collected (COD)</span>
          <span>
            {formatOrderAmount(amountToCollect, orderData, locale, countryCode)}
          </span>
        </div>
      )} */}
    </div>
  );
}

function OrderPriceBreakup({
  orderData,
  locale,
  countryCode,
  showSplitPaymentBreakup,
  t,
}) {
  if (showSplitPaymentBreakup) {
    return (
      <OrderSplitPaidPriceBreakup
        orderData={orderData}
        locale={locale}
        countryCode={countryCode}
        t={t}
      />
    );
  }

  return (
    <>
      <PriceBreakup
        customClassName={styles.customStyles}
        breakUpValues={orderData?.breakup_values}
        cartItemCount={getOrderItemCount(orderData)}
        currencySymbol={orderData?.breakup_values?.[0]?.currency_symbol}
      />
    </>
  );
}

// Payment Info Component
function PaymentInfo({ orderData, isLoggedIn, locale, countryCode, t }) {
  if (!isLoggedIn) {
    return null;
  }

  const mergedPaymentInfos = getMergedPaymentInfos(orderData);

  if (mergedPaymentInfos.length === 0) {
    return null;
  }

  return (
    <div className={styles["payment-wrapper"]}>
      <div className={styles.mode}>{t("resource.common.payment_mode")}</div>
      {mergedPaymentInfos.map((paymentInfo, idx) => (
        <div
          key={`${paymentInfo?.display_name || paymentInfo?.mode}-${idx}`}
          className={styles["mode-data"]}
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <span style={{ display: "flex", alignItems: "center" }}>
            <img
              src={
                paymentInfo?.logo ||
                "https://cdn.iconscout.com/icon/premium/png-512-thumb/debit-card-10-742447.png?f=webp&w=256"
              }
              alt={paymentInfo?.mode}
            />
            <span
              className={styles["mode-name"]}
              style={{ marginLeft: 12, marginTop: 6 }}
            >
              {translateDynamicLabel(
                paymentInfo?.display_name || paymentInfo?.mode || "",
                t
              ) || t("resource.order.cod")}
            </span>
          </span>
          <span className={styles["mode-amount"]}>
            {paymentInfo?.amount !== undefined && paymentInfo?.amount !== null
              ? priceFormatCurrencySymbol(
                  paymentInfo?.currency_symbol ||
                    orderData?.breakup_values?.[0]?.currency_symbol,
                  paymentInfo?.amount,
                  formatLocale(locale, countryCode, true),
                  null,
                  true
                )
              : null}
          </span>
        </div>
      ))}
    </div>
  );
}

// Delivery Address Component
function DeliveryAddress({ orderData, isLoggedIn, t }) {
  if (!isLoggedIn) {
    return null;
  }

  const getFullAddress = (addr) => {
    if (addr) {
      return getAddressStr(addr, false);
    }
  };

  const getPhoneNumber = (addr) => {
    const countryCode = addr?.country_code || addr?.country_phone_code;
    const phone = addr?.phone;

    if (!phone) return null;

    if (countryCode) {
      return `${countryCode} ${phone}`;
    }

    return phone;
  };

  const getAddressData = orderData?.shipments?.[0]?.delivery_address;

  if (!getAddressData) {
    return null;
  }

  return (
    <div className={styles["delivery-wrapper"]}>
      <div className={styles["delivery-header"]}>
        {t("resource.order.delivery_address")}
      </div>
      <div className={styles["delivery-details"]}>
        <div className={styles["name-label"]}>
          <div className={styles.name}>{getAddressData?.name}</div>
          <div className={styles.label}>
            {translateDynamicLabel(
              getAddressData?.address_type &&
                typeof getAddressData.address_type === "string"
                ? getAddressData.address_type.charAt(0).toUpperCase() +
                    getAddressData.address_type.slice(1)
                : getAddressData?.address_type || "",
              t
            )}
          </div>
        </div>
        <div className={styles["address-phone"]}>
          <div className={styles.address}>{getFullAddress(getAddressData)}</div>
          <div className={styles.phone}>{getPhoneNumber(getAddressData)}</div>
        </div>
      </div>
    </div>
  );
}

// Main Component
export function Component({
  fpi,
  globalConfig,
  blocks = [],
  customProps = {},
}) {
  const { t } = useGlobalTranslation("translation");
  const { language, countryCode } = useGlobalStore(fpi.getters.i18N_DETAILS);
  const locale = language?.locale;

  const {
    orderData,
    isLoggedIn,
    showSplitPaymentBreakup = false,
  } = customProps;

  if (!orderData?.order_id) {
    return null;
  }

  // Check if both payment_info and delivery_address blocks exist to wrap them together
  const hasPaymentInfo = blocks.some((b) => b.type === "payment_info");
  const hasDeliveryAddress = blocks.some((b) => b.type === "delivery_address");
  const shouldWrapPaymentAndAddress =
    hasPaymentInfo &&
    hasDeliveryAddress &&
    isLoggedIn &&
    !showSplitPaymentBreakup;

  return (
    <>
      {blocks.map((block, index) => {
        const key = `${block.type}_${index}`;

        switch (block.type) {
          case "order_header":
            return (
              <OrderHeader
                key={key}
                orderData={orderData}
                isLoggedIn={isLoggedIn}
                locale={locale}
                countryCode={countryCode}
                t={t}
              />
            );

          case "shipment_list":
            return (
              <ShipmentList
                key={key}
                orderData={orderData}
                isLoggedIn={isLoggedIn}
                locale={locale}
                countryCode={countryCode}
                getGroupedShipmentBags={getGroupedShipmentBags}
                globalConfig={globalConfig}
                t={t}
              />
            );

          case "price_breakup":
            return (
              <OrderPriceBreakup
                key={key}
                orderData={orderData}
                locale={locale}
                countryCode={countryCode}
                showSplitPaymentBreakup={showSplitPaymentBreakup}
                t={t}
              />
            );

          case "payment_info":
            if (showSplitPaymentBreakup) {
              return null;
            }

            // If both payment_info and delivery_address exist, wrap them together
            if (shouldWrapPaymentAndAddress) {
              const deliveryBlock = blocks.find(
                (b) => b.type === "delivery_address"
              );
              const deliveryIndex = blocks.indexOf(deliveryBlock);
              // Only render the wrapper on the first block (payment_info)
              if (index < deliveryIndex) {
                return (
                  <div
                    key="payment-address-wrapper"
                    className={`${styles["payment-address"]} fontBody`}
                  >
                    <PaymentInfo
                      orderData={orderData}
                      isLoggedIn={isLoggedIn}
                      locale={locale}
                      countryCode={countryCode}
                      t={t}
                    />
                    <DeliveryAddress
                      orderData={orderData}
                      isLoggedIn={isLoggedIn}
                      t={t}
                    />
                  </div>
                );
              }
              // Skip delivery_address as it's already rendered above
              return null;
            }
            // Render standalone with proper wrapper
            return (
              <div key={key} className="fontBody" style={{ marginTop: "16px" }}>
                <PaymentInfo
                  orderData={orderData}
                  isLoggedIn={isLoggedIn}
                  locale={locale}
                  countryCode={countryCode}
                  t={t}
                />
              </div>
            );

          case "delivery_address":
            // If wrapped with payment_info, skip rendering here
            if (shouldWrapPaymentAndAddress) {
              return null;
            }
            // Render standalone with proper wrapper
            return (
              <div key={key} className="fontBody" style={{ marginTop: "16px" }}>
                <DeliveryAddress
                  orderData={orderData}
                  isLoggedIn={isLoggedIn}
                  t={t}
                />
              </div>
            );

          case "customSection":
            return <BlockRenderer key={key} block={block} />;

          default:
            return null;
        }
      })}
    </>
  );
}

export const settings = {
  label: "t:resource.sections.order_status.order_status",
  props: [],
  blocks: [
    {
      type: "order_header",
      name: "t:resource.sections.order_status.order_header",
      props: [],
    },
    {
      type: "shipment_list",
      name: "t:resource.sections.order_status.shipment_list",
      props: [],
    },
    {
      type: "price_breakup",
      name: "t:resource.sections.order_status.price_breakup",
      props: [],
    },
    {
      type: "payment_info",
      name: "t:resource.sections.order_status.payment_information",
      props: [],
    },
    {
      type: "delivery_address",
      name: "t:resource.sections.order_status.delivery_address",
      props: [],
    },
  ],
  preset: {
    blocks: [
      {
        name: "t:resource.sections.order_status.order_header",
      },
      {
        name: "t:resource.sections.order_status.shipment_list",
      },
      {
        name: "t:resource.sections.order_status.price_breakup",
      },
      {
        name: "t:resource.sections.order_status.payment_information",
      },
      {
        name: "t:resource.sections.order_status.delivery_address",
      },
    ],
  },
};

export default Component;
