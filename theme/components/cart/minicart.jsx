import React, {
  useState,
  useCallback,
  useEffect,
  useRef,
  useMemo,
} from "react";
import { useGlobalTranslation } from "fdk-core/utils";
import { FDKLink } from "fdk-core/components";
import { currencyFormat, getProductImgAspectRatio } from "../../helper/utils";
import Modal from "@gofynd/theme-template/components/core/modal/modal";
import "@gofynd/theme-template/components/core/modal/modal.css";
import styles from "./minicart.less";
import PercentDiscountIcon from "../../assets/images/percent-discount-icon.svg";
import CouponNotAppliedIcon from "../../assets/images/coupon-not-applied.svg";
import AppliedCouponIcon from "../../assets/images/applied-coupon-big.svg";
import FyButton from "@gofynd/theme-template/components/core/fy-button/fy-button";
import "@gofynd/theme-template/components/core/fy-button/fy-button.css";
import FyDropdown from "@gofynd/theme-template/components/core/fy-dropdown/fy-dropdown";
import "@gofynd/theme-template/components/core/fy-dropdown/fy-dropdown.css";
import GstCard from "@gofynd/theme-template/page-layouts/cart/Components/gst-card/gst-card";
import "@gofynd/theme-template/page-layouts/cart/Components/gst-card/gst-card.css";
import DeliveryLocation from "@gofynd/theme-template/page-layouts/cart/Components/delivery-location/delivery-location";
import "@gofynd/theme-template/page-layouts/cart/Components/delivery-location/delivery-location.css";
import Shimmer from "../shimmer/shimmer";
import { CouponSuccessModal } from "@gofynd/theme-template/page-layouts/cart/Components/coupon/coupon";
import "@gofynd/theme-template/page-layouts/cart/Components/coupon/coupon.css";
import WishlistIcon from "../../assets/images/cart_wishlist.svg";
import DeleteAllIcon from "../../assets/images/cart_deleteAll.svg";
import ChevronDownIcon from "../../assets/images/arrow-down-mini.svg";
import CloseIcon from "../../assets/images/item-close.svg";
import ArrowLeftIcon from "../../assets/images/arrow-left.svg";
import EmptyCartIcon from "../../assets/images/empty-cart.svg";

/* Stable, index-aware key so selection survives re-renders across the same cart. */
const getItemKey = (item, index) =>
  `${item?.key || item?.product?.uid || "item"}-${index}`;

/* useGlobalTranslation returns the key itself when a string is missing, so a
   plain `t(key) || fallback` never falls back. This helper does. */
const tr = (t, key, fallback) => {
  const value = t(key);
  return !value || value === key ? fallback : value;
};

/* ------------------------------------------------------------------ *
 * Compact coupon strip + expandable coupon list
 * ------------------------------------------------------------------ */
const MiniCartOfferCard = ({
  coupon_code: code,
  title: offerTitle,
  subtitle,
  expires_on: expiresOn,
  is_applicable: isApplicable,
  applyCoupon,
  removeCoupon,
  selectedCouponCode = "",
  selectedCouponId = "",
  isCartUpdating = false,
  t,
}) => {
  const isSelected = code === selectedCouponCode && selectedCouponCode !== "";

  return (
    <div className={styles.offerCard}>
      <div className={styles.offerCardHeader}>
        <div className={styles.offerCardTitleCol}>
          <span className={styles.offerCardCodeTitle}>
            {code} - {offerTitle}
          </span>
          <span
            className={`${styles.offerCardSubtitle} ${!isApplicable ? styles.offerCardSubtitleWarn : ""}`}
          >
            {subtitle}
          </span>
        </div>

        {isSelected ? (
          <button
            type="button"
            className={styles.offerCardRemoveBtn}
            onClick={() => removeCoupon(selectedCouponId)}
          >
            {t("resource.cart.remove_coupon")}
          </button>
        ) : (
          <button
            type="button"
            className={styles.offerCardApplyBtn}
            disabled={!isApplicable || isCartUpdating}
            onClick={() => applyCoupon(code)}
          >
            {t("resource.facets.apply_caps")}
          </button>
        )}
      </div>
      {isApplicable && (
        <>
          <hr className={styles.offerCardDivider} />
          <p className={styles.offerCardExpires}>{expiresOn}</p>
        </>
      )}
    </div>
  );
};

const MiniCartNoCouponsAvailable = ({ t }) => (
  <div className={styles.noCouponsAvailable}>
    <div className={styles.noCouponsIconWrap}>
      <PercentDiscountIcon />
    </div>
    <div className={styles.noCouponsTextCol}>
      <h3 className={styles.noCouponsHeading}>
        {t("resource.cart.no_coupons_available")}
      </h3>
      <p className={styles.noCouponsBody}>
        {t("resource.cart.coupon_code_prompt")}
      </p>
    </div>
  </div>
);

const MiniCartCoupons = ({
  availableCouponList = [],
  onApplyCoupon = () => {},
  onRemoveCouponClick = () => {},
  appliedCoupon = null,
  isCartUpdating = false,
  couponId = "",
  couponCode = "",
  couponError = null,
  t,
}) => {
  const [showCoupons, setShowCoupons] = useState(false);
  const [couponInput, setCouponInput] = useState("");
  const [showCouponError, setShowCouponError] = useState(true);
  const [lastSubmittedCoupon, setLastSubmittedCoupon] = useState("");

  const selectedCouponCode =
    couponCode || (appliedCoupon?.is_applied ? appliedCoupon?.code : "") || "";
  const selectedCouponId =
    couponId || (appliedCoupon?.is_applied ? appliedCoupon?.uid : "") || "";
  const hasAppliedCoupon = Boolean(selectedCouponCode);
  const previousAppliedCouponCode = useRef(selectedCouponCode);

  const closeCouponDrawer = () => {
    setShowCoupons(false);
    setCouponInput("");
    setShowCouponError(false);
    setLastSubmittedCoupon("");
  };

  /* First applicable coupon becomes the "Save with X" suggestion in the strip. */
  const bestCoupon = useMemo(
    () => availableCouponList.find((coupon) => coupon?.is_applicable) || null,
    [availableCouponList]
  );

  useEffect(() => {
    const couponWasApplied =
      selectedCouponCode &&
      previousAppliedCouponCode.current !== selectedCouponCode;

    previousAppliedCouponCode.current = selectedCouponCode;

    if (couponWasApplied) {
      setShowCoupons(false);
      setCouponInput("");
      setShowCouponError(false);
    }
  }, [selectedCouponCode]);

  useEffect(() => {
    if (!couponError) setLastSubmittedCoupon("");
  }, [couponError]);

  const handleApplyTyped = () => {
    const trimmed = couponInput.trim();
    if (!trimmed) return;
    if (showCouponError && couponError && lastSubmittedCoupon === trimmed)
      return;
    setLastSubmittedCoupon(trimmed);
    setShowCouponError(true);
    onApplyCoupon(trimmed, {
      errorDisplay: "inline",
      fallbackErrorMessage: t("resource.cart.sorry_invalid_coupon"),
      onSuccess: closeCouponDrawer,
    });
  };

  const handleSelectCoupon = (code = "") => {
    if (!code) return;
    setShowCouponError(true);
    onApplyCoupon(code, {
      errorDisplay: "inline",
      fallbackErrorMessage: t("resource.cart.sorry_invalid_coupon"),
      onSuccess: closeCouponDrawer,
    });
  };

  const handleCouponInputChange = (event) => {
    setCouponInput(event.target.value);
    setShowCouponError(false);
  };

  const handleToggleCoupons = () => {
    setShowCoupons((prev) => {
      if (prev) {
        setCouponInput("");
        setShowCouponError(false);
      }
      return !prev;
    });
  };

  const renderCouponStripTitle = () => {
    if (hasAppliedCoupon) {
      return (
        <span className={styles.couponStripTitle}>
          {selectedCouponCode} {tr(t, "resource.cart.applied", "applied")}
        </span>
      );
    }
    if (bestCoupon) {
      return (
        <span className={styles.couponStripTitle}>
          {tr(t, "resource.common.save", "Save")} {bestCoupon.title} with{" "}
          <strong>{bestCoupon.coupon_code}</strong>
        </span>
      );
    }
    return (
      <span className={styles.couponStripTitle}>
        {tr(
          t,
          "resource.cart.view_offers_and_coupons",
          "View Offers & Coupons"
        )}
      </span>
    );
  };

  const bestOffer = bestCoupon || availableCouponList?.[0];
  const moreOffers =
    availableCouponList?.filter((coupon) => coupon !== bestOffer) || [];

  const renderOfferCard = (coupon, keySuffix = "best") => (
    <MiniCartOfferCard
      key={`${coupon?.coupon_code || "coupon"}-${keySuffix}`}
      coupon_code={coupon?.coupon_code}
      title={coupon?.title}
      subtitle={coupon?.sub_title}
      expires_on={coupon?.expires_on}
      applyCoupon={handleSelectCoupon}
      removeCoupon={onRemoveCouponClick}
      selectedCouponCode={selectedCouponCode}
      selectedCouponId={selectedCouponId}
      is_applicable={coupon?.is_applicable}
      isCartUpdating={isCartUpdating}
      t={t}
    />
  );

  return (
    <>
      <div className={styles.couponsSection}>
        <div className={styles.couponStrip}>
          <div className={styles.couponStripIconContainer}>
            {hasAppliedCoupon ? (
              <AppliedCouponIcon
                className={`${styles.couponStripIcon} ${styles.appliedCouponStripIcon}`}
              />
            ) : (
              <CouponNotAppliedIcon className={styles.couponStripIcon} />
            )}
          </div>

          <div className={styles.couponStripContent}>
            {renderCouponStripTitle()}

            <button
              type="button"
              className={styles.viewAllCouponsBtn}
              onClick={handleToggleCoupons}
            >
              {tr(t, "resource.cart.view_all_coupons", "View all coupons")}
              <span className={styles.viewAllCouponsArrow}>›</span>
            </button>
          </div>

          {hasAppliedCoupon ? (
            <button
              type="button"
              className={styles.couponStripActionBtn}
              onClick={() => onRemoveCouponClick(selectedCouponId)}
              disabled={isCartUpdating || !selectedCouponId}
            >
              {tr(t, "resource.facets.remove_caps", "REMOVE")}
            </button>
          ) : (
            <button
              type="button"
              className={styles.couponStripActionBtn}
              onClick={() => handleSelectCoupon(bestCoupon?.coupon_code)}
              disabled={!bestCoupon || isCartUpdating}
            >
              {t("resource.facets.apply_caps")}
            </button>
          )}
        </div>
      </div>

      <Modal
        isOpen={showCoupons}
        closeDialog={closeCouponDrawer}
        modalType="right-modal"
        hideHeader
        containerClassName={styles.couponDrawerModal}
        bodyClassName={styles.couponDrawerBody}
      >
        <div className={styles.couponDrawer}>
          <div className={styles.couponDrawerHeader}>
            <button
              type="button"
              className={styles.couponDrawerBackBtn}
              onClick={closeCouponDrawer}
              aria-label={tr(t, "resource.common.back", "Back")}
            >
              <ArrowLeftIcon />
            </button>
            <h2>
              {tr(t, "resource.cart.coupons_and_offers", "Coupons & Offers")}
            </h2>
          </div>

          <div className={styles.couponDrawerContent}>
            <div className={styles.couponInputWrapper}>
              <div
                className={`${styles.couponInputRow} ${
                  showCouponError && couponError?.message
                    ? styles.couponInputError
                    : ""
                }`}
              >
                <input
                  type="text"
                  value={couponInput}
                  placeholder={t("resource.cart.enter_coupon_code")}
                  onChange={handleCouponInputChange}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault();
                      handleApplyTyped();
                    }
                  }}
                  disabled={isCartUpdating}
                  aria-label={t("resource.cart.enter_coupon_code")}
                />
                <button
                  type="button"
                  className={styles.couponApplyBtn}
                  onClick={handleApplyTyped}
                  disabled={
                    !couponInput.trim() ||
                    isCartUpdating ||
                    (showCouponError &&
                      !!couponError &&
                      lastSubmittedCoupon === couponInput.trim())
                  }
                >
                  {t("resource.facets.apply_caps")}
                </button>
              </div>
              {showCouponError && couponError?.message && (
                <div className={styles.couponError}>{couponError.message}</div>
              )}
            </div>

            {availableCouponList?.length > 0 ? (
              <div className={styles.couponListTitleWrapper}>
                {bestOffer ? (
                  <section className={styles.couponOfferSection}>
                    <h3>{tr(t, "resource.cart.best_offer", "BEST OFFER")}</h3>
                    {renderOfferCard(bestOffer)}
                  </section>
                ) : null}
                {moreOffers.length ? (
                  <section className={styles.couponOfferSection}>
                    <h3>{tr(t, "resource.cart.more_offers", "MORE OFFERS")}</h3>
                    <div className={styles.bestOfferContainer}>
                      {moreOffers.map((coupon, index) =>
                        renderOfferCard(coupon, index)
                      )}
                    </div>
                  </section>
                ) : null}
              </div>
            ) : (
              <MiniCartNoCouponsAvailable t={t} />
            )}
          </div>
        </div>
      </Modal>
    </>
  );
};

/* ------------------------------------------------------------------ *
 * Always-visible price summary
 * ------------------------------------------------------------------ */
const MiniCartPriceSummary = ({
  breakUpValues = [],
  cartItemCount = 0,
  formatAmount,
  isLoading = false,
  t,
}) => {
  /* Every breakup line except the grand total, dropping zero-value rows so the
     summary stays as clean as the mockup (Total MRP / Sale price / Subtotal). */
  const rows = breakUpValues.filter(
    (row) =>
      row &&
      row.key !== "total" &&
      row.name !== "total" &&
      Number(row.value) !== 0
  );
  const totalRow = breakUpValues.find(
    (row) => row?.key === "total" || row?.name === "total"
  );
  const formatSummaryAmount = (value) => {
    const numericValue = Number(value);

    if (!Number.isNaN(numericValue) && numericValue < 0) {
      return `-${formatAmount(Math.abs(numericValue))}`;
    }

    return formatAmount(value);
  };

  return (
    <div className={styles.priceSummary}>
      <div className={styles.priceSummaryHeader}>
        {tr(t, "resource.common.price_summary", "PRICE SUMMARY")} (
        {cartItemCount}{" "}
        {cartItemCount === 1
          ? t("resource.common.item")
          : t("resource.common.items")}
        )
      </div>

      <div className={styles.priceSummaryRows}>
        {isLoading ? (
          <>
            <div className={styles.summaryRow}>
              <Shimmer width="40%" height="12px" />
              <Shimmer width="25%" height="12px" />
            </div>
            <div className={styles.summaryRow}>
              <Shimmer width="35%" height="12px" />
              <Shimmer width="25%" height="12px" />
            </div>
          </>
        ) : (
          <>
            {rows.map((row, index) => (
              <div
                key={`${row.key || row.name}-${index}`}
                className={`${styles.summaryRow} ${
                  Number(row.value) < 0 ? styles.summaryRowCredit : ""
                }`}
              >
                <span className={styles.summaryLabel}>{row.display}</span>
                <span className={styles.summaryAmount}>
                  {formatSummaryAmount(row.value)}
                </span>
              </div>
            ))}

            {totalRow && (
              <>
                <div className={styles.summaryDivider} />
                <div className={`${styles.summaryRow} ${styles.summaryTotal}`}>
                  <span className={styles.summaryLabel}>
                    {tr(t, "resource.cart.amount_payable", "Amount Payable")}
                  </span>
                  <span className={styles.summaryAmount}>
                    {formatSummaryAmount(totalRow.value)}
                  </span>
                </div>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
};

/* ------------------------------------------------------------------ *
 * Free gifts
 * ------------------------------------------------------------------ */
const MiniCartFreeGifts = ({
  freeGiftItems = [],
  t,
  onNavigateToProduct,
  globalConfig,
}) => {
  if (!freeGiftItems.length) return null;

  return (
    <div className={styles.freeGiftsSection}>
      <div className={styles.freeGiftsHeader}>
        {freeGiftItems.length} Free gifts Added
      </div>
      <div className={styles.freeGiftsList}>
        {freeGiftItems.map((gift) => (
          <div className={styles.freeGiftCard} key={gift.key}>
            {gift.image ? (
              <div
                className={styles.freeGiftImage}
                role="button"
                tabIndex={0}
                style={{ cursor: "pointer" }}
                onClick={() => gift.slug && onNavigateToProduct?.(gift.slug)}
                onKeyDown={(event) => {
                  if (
                    (event.key === "Enter" || event.key === " ") &&
                    gift.slug
                  ) {
                    event.preventDefault();
                    onNavigateToProduct?.(gift.slug);
                  }
                }}
              >
                <img
                  src={gift.image}
                  alt={gift.name}
                  className={
                    globalConfig?.img_fill
                      ? styles.imageCover
                      : styles.imageContain
                  }
                />
              </div>
            ) : (
              <div className={styles.freeGiftImageFallback} />
            )}
            <div className={styles.freeGiftInfo}>
              <div className={styles.freeGiftName}>
                {gift.name || t("resource.cart.free_gift_added")}
              </div>
              {gift.quantity ? (
                <div className={styles.freeGiftQty}>
                  {t("resource.common.quantity")}: {gift.quantity}
                </div>
              ) : null}
              <div className={styles.freeGiftTag}>
                {t("resource.common.free")}
              </div>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};

const getFreeGiftItems = (item) =>
  item?.promotions_applied?.flatMap((promotion, promotionIndex) => {
    if (promotion?.promotion_type !== "free_gift_items") return [];

    return (promotion?.applied_free_articles || []).map((gift, giftIndex) => {
      const details = gift?.free_gift_item_details || {};
      const giftImage = details?.item_images_url?.[0] || "";

      return {
        key: `${promotionIndex}-${gift?.article_id || details?.item_id || giftIndex}`,
        name: details?.item_name || "",
        quantity: gift?.quantity,
        slug: details?.item_slug,
        image: giftImage ? giftImage.replace("original", "resize-w:140") : "",
      };
    });
  }) || [];

const MINICART_QTY_OPTIONS_LIMIT = 15;

/**
 * Resolves the quantity ceiling for a cart line, mirroring the cart page
 * (firestone chip-item `getMaxQuantity` + moq) so the minicart never offers a
 * quantity the cart itself would reject.
 *
 * The `max_quantity` scopes are alternatives selected by buybox mode, not
 * limits to be stacked: `item` is stock across all sellers and stores,
 * `item_seller` narrows it to one seller and `item_store` to one store.
 * Reading the wrong scope either over-offers (the cart rejects the update) or
 * needlessly under-offers, so the buybox config picks exactly one.
 */
const getMiniCartMaxQuantity = (item, buybox) => {
  const moqMaximum = item?.moq?.maximum || Number.POSITIVE_INFINITY;

  // Made-To-Order items carry no sellable stock (max_quantity.item is null),
  // so moq.maximum is the only ceiling that applies.
  if (item?.custom_order?.is_custom_order) {
    return Number.isFinite(moqMaximum)
      ? moqMaximum
      : MINICART_QTY_OPTIONS_LIMIT;
  }

  const isBuyboxSelectable = Boolean(
    buybox?.show_name && buybox?.enable_selection
  );
  let stockMaximum;
  if (isBuyboxSelectable && buybox?.is_seller_buybox_enabled) {
    stockMaximum = item?.max_quantity?.item_seller;
  } else if (isBuyboxSelectable) {
    stockMaximum = item?.max_quantity?.item_store;
  } else {
    stockMaximum = item?.max_quantity?.item;
  }

  // No stock ceiling reported: keep the previous permissive default rather
  // than locking the selector, and let the cart reject if it disagrees.
  if (!stockMaximum) {
    return Number.isFinite(moqMaximum)
      ? moqMaximum
      : MINICART_QTY_OPTIONS_LIMIT;
  }

  return Math.min(moqMaximum, stockMaximum);
};

/**
 * Builds the selectable quantities for a cart line.
 *
 * Quantities live on the item's MOQ grid — `moq.minimum` plus whole multiples
 * of `moq.increment_unit` (the same step the cart page's +/- control uses) —
 * so the dropdown cannot offer a value below the minimum or off the required
 * step, which the cart would reject.
 *
 * The current quantity is always appended when it falls outside that grid: the
 * dropdown selects by value, so an item already sitting at an off-grid or
 * over-ceiling quantity would otherwise render with nothing selected and give
 * the user no way to correct it.
 */
const buildMiniCartQtyOptions = (item, buybox) => {
  const currentQuantity = item?.quantity || 1;
  const ceiling = getMiniCartMaxQuantity(item, buybox);
  const minimum = Math.max(1, Number(item?.moq?.minimum) || 1);
  const step = Math.max(1, Number(item?.moq?.increment_unit) || 1);

  const options = [];
  for (
    let qty = minimum;
    qty <= ceiling && options.length < MINICART_QTY_OPTIONS_LIMIT;
    qty += step
  ) {
    options.push(qty);
  }

  // The grid stops at the valid ceiling, so a current quantity that is
  // off-grid or above it is appended as the single recovery value. The
  // intermediate quantities between the ceiling and it are never offered,
  // since the cart would reject every one of them.
  if (!options.includes(currentQuantity)) {
    options.push(currentQuantity);
    options.sort((a, b) => a - b);
  }

  return options;
};

/* ------------------------------------------------------------------ *
 * Single cart line item
 * ------------------------------------------------------------------ */
const MiniCartItem = ({
  item,
  index,
  formatAmount,
  t,
  isCartUpdating,
  onSetQuantity,
  onSizeClick,
  onRemove,
  onNavigateToProduct = () => {},
  globalConfig,
  buybox,
}) => {
  const thumbnailUrl = item?.product?.images?.[0]?.url;
  const size = item?.article?.size || "";
  const sellerName = item?.article?.seller?.name;
  const storeName = item?.article?.store?.name;
  const soldBy = [sellerName, storeName].filter(Boolean).join(", ");
  const freeGiftItems = getFreeGiftItems(item);

  const effectivePrice =
    item?.price?.converted?.effective ?? item?.price?.base?.effective;
  const markedPrice =
    item?.price?.converted?.marked ?? item?.price?.base?.marked;
  const showDiscount = markedPrice && effectivePrice < markedPrice;
  const isOutOfStock = item?.availability?.out_of_stock || false;
  const isNotDeliverable = item?.availability?.deliverable === false;
  const imageAspectRatio = getProductImgAspectRatio(globalConfig);

  const quantity = item?.quantity || 1;
  const qtyOptions = buildMiniCartQtyOptions(item, buybox);

  return (
    <div className={styles.item}>
      <div
        className={styles.thumbnailWrapper}
        role="button"
        tabIndex={0}
        style={{
          cursor: "pointer",
          "--miniCartImageAspectRatio": imageAspectRatio,
        }}
        onClick={() => onNavigateToProduct(item?.product?.slug)}
        onKeyDown={(event) => {
          if (
            (event.key === "Enter" || event.key === " ") &&
            item?.product?.slug
          ) {
            event.preventDefault();
            onNavigateToProduct(item?.product?.slug);
          }
        }}
      >
        {thumbnailUrl ? (
          <img
            src={thumbnailUrl.replace("original", "resize-w:200")}
            alt={item?.product?.name}
            className={`${styles.thumbnail} ${
              globalConfig?.img_fill ? styles.imageCover : styles.imageContain
            }`}
          />
        ) : (
          <div className={styles.thumbnailFallback} />
        )}
      </div>

      <div className={styles.itemInfo}>
        <div className={styles.itemTopRow}>
          <div className={styles.brandRows}>
            <div className={styles.brandName}>{item?.product?.brand?.name}</div>
            <div className={styles.name} title={item?.product?.name}>
              {item?.product?.name}
            </div>
            {soldBy && (
              <div className={styles.soldBy}>
                {tr(t, "resource.common.sold_by", "Sold by")}: {soldBy}
              </div>
            )}
          </div>
          <button
            type="button"
            className={styles.removeItemBtn}
            onClick={(event) => onRemove(event, item, index)}
            disabled={isCartUpdating}
            aria-label={t("resource.common.remove")}
          >
            <CloseIcon />
          </button>
        </div>

        <div className={styles.itemControls}>
          <button
            type="button"
            className={styles.sizeDropdown}
            disabled={isCartUpdating}
            onClick={() => onSizeClick(item, index)}
            aria-label={tr(t, "resource.common.select_size", "Select size")}
          >
            <span className={styles.sizeDropdownLabel}>
              {tr(t, "resource.common.size", "Size")}:
            </span>
            <span className={styles.sizeValue}>{size}</span>
            <ChevronDownIcon className={styles.dropdownChevron} />
          </button>

          <FyDropdown
            options={qtyOptions.map((qty) => ({
              key: String(qty),
              display: String(qty),
            }))}
            value={String(quantity)}
            valuePrefix="Qty:"
            disableSearch
            disabled={isCartUpdating}
            containerClassName={styles.qtyProjectDropdown}
            dropdownClassName={styles.qtyProjectDropdownBox}
            dropdownButtonClassName={styles.qtyProjectDropdownButton}
            dropdownIconClassName={styles.qtyProjectDropdownIcon}
            dropdownListClassName={styles.qtyProjectDropdownList}
            dropdownOptionClassName={styles.qtyProjectDropdownOption}
            valueClassName={styles.qtyProjectDropdownValue}
            onChange={(nextQuantity) =>
              onSetQuantity(item, index, Number(nextQuantity))
            }
          />
        </div>

        <div className={styles.priceRow}>
          <span className={styles.effectivePrice}>
            {formatAmount(effectivePrice)}
          </span>
          {showDiscount && (
            <span className={styles.markedPrice}>
              {formatAmount(markedPrice)}
            </span>
          )}
          {item?.discount ? (
            <span className={styles.discount}>{item?.discount}</span>
          ) : null}
        </div>
        {isNotDeliverable && (
          <div className={`${styles.outOfStockChip} ${styles.unserviceable}`}>
            <span>{t("resource.cart.item_not_deliverable")}</span>
          </div>
        )}
        {isOutOfStock && (
          <div className={styles.outOfStockChip}>
            <span>{t("resource.common.out_of_stock")}</span>
          </div>
        )}
      </div>
      <MiniCartFreeGifts
        freeGiftItems={freeGiftItems}
        t={t}
        onNavigateToProduct={onNavigateToProduct}
        globalConfig={globalConfig}
      />
    </div>
  );
};

/* ------------------------------------------------------------------ *
 * Minicart shell
 * ------------------------------------------------------------------ */
const Minicart = ({
  isOpen,
  onClose = () => {},
  onCheckout = () => {},
  onLogin = () => {},
  onViewCart = () => {},
  deliveryLocationProps = {},
  isLoggedIn = false,
  acceptOrder = true,
  miniCartItems = [],
  miniCartSummary = {},
  currencySymbol = "",
  globalConfig = {},
  isCartUpdating = false,
  onUpdateCartItems = () => {},
  onMoveAllToWishlist = () => {},
  onClearEntireCart = () => {},
  fetchProductSizes = async () => [],
  cartItemCount = 0,
  isValid = true,
  isNotServicable = false,
  isOutOfStock = false,
  isLoading = false,
  availableCouponList = [],
  onApplyCoupon = () => {},
  onRemoveCouponClick = () => {},
  couponError = null,
  appliedCoupon = null,
  miniCartBreakupValues = [],
  gstDetails = {},
  isGstInput = null,
  buybox = {},
  couponSuccessGif,
  isCouponSuccessModalOpen = false,
  onCouponSuccessCloseModalClick = () => {},
  couponId,
  couponCode,
  isCouponListModalOpen = false,
  onCouponBoxClick = () => {},
  onCouponListCloseModalClick = () => {},
  successCoupon,
}) => {
  const { t } = useGlobalTranslation("translation");
  const [sizeModalItem, setSizeModalItem] = useState(null);
  const [selectedSize, setSelectedSize] = useState("");
  const [fetchedSizes, setFetchedSizes] = useState([]);
  const [isSizesLoading, setIsSizesLoading] = useState(false);
  const [sizeModalError, setSizeModalError] = useState("");
  const [bulkConfirmAction, setBulkConfirmAction] = useState(null);
  const [isBulkActionPending, setIsBulkActionPending] = useState(false);

  const formatAmount = useCallback(
    (amount) => {
      if (amount == null) return "";
      if (typeof amount === "string") return amount;
      const parsedAmount = Number(amount);
      if (Number.isNaN(parsedAmount)) return amount;
      return currencyFormat(parsedAmount, currencySymbol);
    },
    [currencySymbol]
  );

  /* Keep the header amount aligned with the final Amount Payable value. */
  const cartAmount = useMemo(() => {
    if (miniCartSummary?.totalPrice != null) {
      return miniCartSummary.totalPrice;
    }

    return miniCartItems.reduce((sum, item) => {
      const price =
        item?.price?.converted?.effective ?? item?.price?.base?.effective ?? 0;
      return sum + Number(price) * (item?.quantity || 1);
    }, 0);
  }, [miniCartItems, miniCartSummary?.totalPrice]);

  const handleNavigateToProduct = useCallback(
    (slug) => {
      if (!slug) return;
      const url = `/product/${slug}`;
      if (typeof window !== "undefined") {
        window.open(url, "_blank");
      }
      onClose();
    },
    [onClose]
  );

  const handleSetQuantity = useCallback(
    (item, index, nextQty) => {
      const size = item?.article?.size || "";
      const safeQty = Math.max(0, nextQty);
      const operation = safeQty === 0 ? "remove_item" : "update_item";
      onUpdateCartItems(null, item, size, safeQty, index, operation);
    },
    [onUpdateCartItems]
  );

  const closeSizeModal = useCallback(() => {
    if (isCartUpdating) return;
    setSizeModalItem(null);
    setSelectedSize("");
    setFetchedSizes([]);
    setSizeModalError("");
  }, [isCartUpdating]);

  const handleSizeClick = useCallback(
    async (item, index) => {
      if (isCartUpdating) return;
      setSizeModalItem({ item, index });
      setSelectedSize("");
      setSizeModalError("");
      setFetchedSizes(item?.availability?.available_sizes || []);

      const slug = item?.product?.slug;
      if (!slug) return;

      setIsSizesLoading(true);
      try {
        const sizes = await fetchProductSizes(slug);
        if (sizes?.length) setFetchedSizes(sizes);
      } finally {
        setIsSizesLoading(false);
      }
    },
    [fetchProductSizes, isCartUpdating]
  );

  const handleConfirmSizeChange = useCallback(async () => {
    const item = sizeModalItem?.item;
    const currentSize = item?.article?.size || "";
    if (!item || !selectedSize || selectedSize === currentSize) return;

    setSizeModalError("");
    const itemIndex = item?.article?.item_index ?? sizeModalItem.index;
    const response = await onUpdateCartItems(
      null,
      item,
      selectedSize,
      item?.quantity || 1,
      itemIndex,
      "update_item",
      false,
      true
    );

    if (response?.success) {
      setSizeModalItem(null);
      setSelectedSize("");
      setFetchedSizes([]);
    } else {
      setSizeModalError(
        response?.message || t("resource.cart.size_update_failed")
      );
    }
  }, [onUpdateCartItems, selectedSize, sizeModalItem, t]);

  const handleRemove = useCallback(
    (event, item, index) => {
      const size = item?.article?.size || "";
      const itemIndex = item?.article?.item_index ?? index;
      onUpdateCartItems(event, item, size, 0, itemIndex, "remove_item");
    },
    [onUpdateCartItems]
  );

  const handleConfirmBulkAction = useCallback(async () => {
    if (isCartUpdating || isBulkActionPending || !miniCartItems.length) return;
    const action = bulkConfirmAction;
    setIsBulkActionPending(true);
    try {
      const succeeded =
        action === "wishlist"
          ? await onMoveAllToWishlist()
          : await onClearEntireCart();
      if (succeeded !== false) {
        setBulkConfirmAction(null);
      }
    } finally {
      setIsBulkActionPending(false);
    }
  }, [
    bulkConfirmAction,
    isBulkActionPending,
    isCartUpdating,
    miniCartItems.length,
    onClearEntireCart,
    onMoveAllToWishlist,
  ]);

  const hasOutOfStockItems =
    miniCartItems.length > 0 &&
    (isOutOfStock ||
      miniCartItems.some((item) => item?.availability?.out_of_stock));
  const shouldDisableCheckout =
    !miniCartItems.length ||
    !isValid ||
    hasOutOfStockItems ||
    isNotServicable ||
    isCartUpdating;
  const guestHasCheckoutAddress =
    deliveryLocationProps?.guestHasCheckoutAddress;
  const miniCartDeliveryLocation = guestHasCheckoutAddress
    ? deliveryLocationProps?.deliveryLocation
    : "";
  const displayedItemCount = cartItemCount || miniCartItems.length;
  const guestCheckoutDisabled = guestHasCheckoutAddress
    ? shouldDisableCheckout || !acceptOrder
    : hasOutOfStockItems;

  const handleGuestCheckout = useCallback(async () => {
    if (!deliveryLocationProps?.onGuestCheckoutClick) return;

    const didNavigateToCheckout =
      await deliveryLocationProps.onGuestCheckoutClick();
    if (didNavigateToCheckout) {
      onClose();
    }
  }, [deliveryLocationProps?.onGuestCheckoutClick, onClose]);

  const handleCheckout = useCallback(async () => {
    const deliveryCheckoutHandler = deliveryLocationProps?.onCheckoutClick;
    if (deliveryCheckoutHandler) {
      // The handler stays on the page when it still needs a pincode or an
      // address, and the minicart hosts that form — closing here would unmount
      // it before the user can fill it in.
      const didNavigateToCheckout = await deliveryCheckoutHandler();
      if (didNavigateToCheckout) {
        onClose();
      }
      return;
    }
    await onCheckout();
    onClose();
  }, [deliveryLocationProps?.onCheckoutClick, onCheckout, onClose]);

  const renderShimmer = () => (
    <div className={styles.shimmerLayout}>
      <div className={styles.shimmerDeliveryHeader}>
        <div className={styles.shimmerDeliveryLeft}>
          <Shimmer width="22px" height="22px" />
          <Shimmer width="58%" height="14px" />
        </div>
        <Shimmer width="48px" height="14px" />
      </div>

      <div className={styles.shimmerItemsContainer}>
        <div className={styles.shimmerItemsHeader}>
          <Shimmer width="132px" height="16px" />
          <Shimmer width="20px" height="20px" />
        </div>

        <div className={styles.shimmerProductList}>
          {[0, 1, 2].map((key) => (
            <div className={styles.shimmerProduct} key={key}>
              <div
                className={styles.shimmerProductImage}
                style={{
                  "--miniCartImageAspectRatio":
                    getProductImgAspectRatio(globalConfig),
                }}
              >
                <Shimmer width="100%" height="100%" />
              </div>
              <div className={styles.shimmerProductInfo}>
                <div className={styles.shimmerProductHeading}>
                  <Shimmer width="38%" height="14px" />
                  <Shimmer width="18px" height="18px" />
                </div>
                <Shimmer width="58%" height="12px" />
                <Shimmer width="76%" height="12px" />
                <div className={styles.shimmerProductControls}>
                  <Shimmer width="86px" height="34px" />
                  <Shimmer width="78px" height="34px" />
                </div>
                <div className={styles.shimmerProductPrice}>
                  <Shimmer width="52px" height="16px" />
                  <Shimmer width="44px" height="12px" />
                  <Shimmer width="48px" height="12px" />
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      <div className={styles.shimmerCouponCard}>
        <Shimmer width="28px" height="28px" />
        <div className={styles.shimmerCouponContent}>
          <Shimmer width="72%" height="14px" />
          <Shimmer width="56%" height="12px" />
        </div>
        <Shimmer width="48px" height="14px" />
      </div>

      <div className={styles.shimmerPriceSummary}>
        <Shimmer width="148px" height="16px" />
        <div className={styles.shimmerSummaryRows}>
          {[0, 1, 2].map((key) => (
            <div className={styles.shimmerSummaryRow} key={key}>
              <Shimmer width="82px" height="12px" />
              <Shimmer width="72px" height="12px" />
            </div>
          ))}
          <div className={styles.shimmerSummaryDivider} />
          <div className={styles.shimmerSummaryRow}>
            <Shimmer width="112px" height="16px" />
            <Shimmer width="82px" height="16px" />
          </div>
        </div>
      </div>
    </div>
  );

  const renderCartBody = () => {
    if (isLoading) {
      return renderShimmer();
    }

    if (miniCartItems.length === 0) {
      return (
        <div className={styles.emptyState}>
          <div className={styles.emptyStateIcon}>
            <EmptyCartIcon />
          </div>
          <h3 className={styles.emptyStateTitle}>
            {tr(t, "resource.cart.minicart_empty_title", "Your cart is empty")}
          </h3>
          <FDKLink to="/" className={styles.emptyStateButton} onClick={onClose}>
            {tr(t, "resource.cart.minicart_browse_products", "Browse Products")}
          </FDKLink>
        </div>
      );
    }

    return (
      <>
        <div className={styles.deliveryItemsGroup}>
          <div className={styles.deliveryLocationWrapper}>
            <DeliveryLocation
              {...deliveryLocationProps}
              deliveryLocation={miniCartDeliveryLocation}
              addressTags={[]}
              btnLabel={
                guestHasCheckoutAddress
                  ? deliveryLocationProps?.btnLabel
                  : t("resource.facets.check")
              }
              isGuestUser={!isLoggedIn}
              acceptOrder={acceptOrder}
              modalOverlayClassName={styles.addressModalOverlay}
              singleLineAddress
              hideContainerBorder
              showDeliveryIcon
            />
          </div>
          <div className={styles.itemsContainer}>
            <div className={styles.itemsHeader}>
              <div className={styles.itemsHeaderSummary}>
                <span className={styles.itemsHeaderCount}>
                  {displayedItemCount}{" "}
                  {displayedItemCount === 1
                    ? t("resource.common.item")
                    : t("resource.common.items")}
                </span>
                <span className={styles.itemsHeaderAmount}>
                  ({formatAmount(cartAmount)})
                </span>
              </div>

              <div className={styles.itemsHeaderActions}>
                {isLoggedIn && (
                  <button
                    type="button"
                    className={styles.bulkWishlistBtn}
                    onClick={() => setBulkConfirmAction("wishlist")}
                    disabled={isCartUpdating || !miniCartItems.length}
                    aria-label={tr(
                      t,
                      "resource.common.move_to_wishlist",
                      "Move all to wishlist"
                    )}
                  >
                    <WishlistIcon />
                  </button>
                )}
                <button
                  type="button"
                  className={styles.bulkDeleteBtn}
                  onClick={() => setBulkConfirmAction("remove")}
                  disabled={isCartUpdating || !miniCartItems.length}
                  aria-label={tr(t, "resource.common.remove", "Remove")}
                >
                  <DeleteAllIcon />
                </button>
              </div>
            </div>

            <div className={styles.itemsList}>
              {miniCartItems.map((item, index) => (
                <MiniCartItem
                  key={getItemKey(item, index)}
                  item={item}
                  index={index}
                  formatAmount={formatAmount}
                  t={t}
                  isCartUpdating={isCartUpdating}
                  onSetQuantity={handleSetQuantity}
                  onSizeClick={handleSizeClick}
                  onRemove={handleRemove}
                  onNavigateToProduct={handleNavigateToProduct}
                  globalConfig={globalConfig}
                  buybox={buybox}
                />
              ))}
            </div>
          </div>
        </div>

        {isGstInput && (
          <div className={styles.gstCardWrapper}>
            <GstCard
              gstNumber={gstDetails?.gstNumber}
              gstCharges={gstDetails?.gstCharges}
              isApplied={gstDetails?.isApplied}
              error={gstDetails?.error}
              onGstChange={gstDetails?.onGstChange}
              onRemoveGstClick={gstDetails?.onRemoveGstClick}
              currencySymbol={currencySymbol}
            />
          </div>
        )}
      </>
    );
  };

  const renderFooterActions = () => {
    const viewCartButton = (
      <FyButton
        className={styles.secondaryCta}
        onClick={onViewCart}
        disabled={isCartUpdating}
      >
        {tr(t, "resource.cart.view_cart", "VIEW CART")}
      </FyButton>
    );

    if (!guestHasCheckoutAddress) {
      return (
        <>
          {hasOutOfStockItems && viewCartButton}
          {hasOutOfStockItems && !isLoggedIn && (
            <FyButton className={styles.secondaryCta} onClick={onLogin}>
              {t("resource.auth.login.login_caps")}
            </FyButton>
          )}
          <FyButton
            className={styles.primaryCta}
            onClick={
              deliveryLocationProps?.onChangeButtonClick ||
              deliveryLocationProps?.onCheckoutClick ||
              handleGuestCheckout
            }
            disabled={isCartUpdating || hasOutOfStockItems}
          >
            {tr(
              t,
              "resource.cart.add_address_to_proceed",
              "ADD ADDRESS TO PROCEED"
            )}
          </FyButton>
        </>
      );
    }

    if (!isLoggedIn) {
      return (
        <>
          {hasOutOfStockItems && viewCartButton}
          <FyButton className={styles.secondaryCta} onClick={onLogin}>
            {t("resource.auth.login.login_caps")}
          </FyButton>
          <FyButton
            className={styles.primaryCta}
            onClick={handleGuestCheckout}
            disabled={guestCheckoutDisabled}
          >
            {t("resource.section.cart.continue_as_guest_caps")}
          </FyButton>
        </>
      );
    }

    return (
      <>
        {viewCartButton}
        <FyButton
          className={styles.primaryCta}
          onClick={handleCheckout}
          disabled={shouldDisableCheckout || !acceptOrder}
        >
          {t("resource.section.cart.checkout_button_caps")}
        </FyButton>
      </>
    );
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        closeDialog={onClose}
        isCancelable
        modalType="right-modal"
        containerStyle={{
          width: 440,
          maxWidth: "440px",
        }}
        headerClassName={`${styles.customHeader}`}
        containerClassName={`${styles.miniCartModal}`}
        title="Cart Preview"
        titleClassName={`${styles.miniCartTitle}`}
        titleContainerStyles={{
          display: "flex",
          gap: "10px",
          alignItems: "center",
        }}
        subTitleClassName={`${styles.miniCartSubTitle}`}
        subTitle={
          isLoading
            ? ""
            : ` (${cartItemCount || miniCartItems.length} ${" "} ${
                cartItemCount === 1
                  ? t("resource.common.item")
                  : t("resource.common.items")
              })`
        }
      >
        <div className={styles.miniCart}>
          <div
            className={`${styles.body} ${
              !isLoading && miniCartItems.length === 0
                ? styles.emptyCartBody
                : ""
            }`}
          >
            {renderCartBody()}

            {!isLoading && miniCartItems.length > 0 && (
              <>
                <MiniCartCoupons
                  availableCouponList={availableCouponList}
                  onApplyCoupon={onApplyCoupon}
                  onRemoveCouponClick={onRemoveCouponClick}
                  appliedCoupon={appliedCoupon}
                  isCartUpdating={isCartUpdating}
                  couponId={couponId}
                  couponCode={couponCode}
                  couponError={couponError}
                  t={t}
                />

                <MiniCartPriceSummary
                  breakUpValues={miniCartBreakupValues}
                  cartItemCount={cartItemCount || miniCartItems.length}
                  formatAmount={formatAmount}
                  isLoading={isLoading}
                  t={t}
                />
              </>
            )}
          </div>

          {miniCartItems.length > 0 && (
            <div className={styles.footer}>
              <div
                className={`${styles.actions} ${
                  hasOutOfStockItems ? styles.outOfStockActions : ""
                }`}
              >
                {renderFooterActions()}
              </div>
            </div>
          )}
        </div>
      </Modal>
      <CouponSuccessModal
        isOpen={isCouponSuccessModalOpen}
        coupon={successCoupon}
        currencySymbol={currencySymbol}
        couponSuccessGif={couponSuccessGif}
        closeDialog={onCouponSuccessCloseModalClick}
      />
      <Modal
        isOpen={!!sizeModalItem}
        closeDialog={closeSizeModal}
        isCancellable={false}
        containerClassName={styles.sizeModalContainer}
        headerClassName={styles.sizeModalHeader}
        title={
          <div className={styles.sizeModalTitle}>
            <div className={styles.sizeModalProduct}>
              <div className={styles.sizeModalImage}>
                {sizeModalItem?.item?.product?.images?.[0]?.url ? (
                  <img
                    src={sizeModalItem.item.product.images[0].url.replace(
                      "original",
                      "resize-w:250"
                    )}
                    alt={
                      sizeModalItem?.item?.product?.name ||
                      t("resource.common.product_image")
                    }
                  />
                ) : null}
              </div>
              <div className={styles.sizeModalProductInfo}>
                <div>
                  <div className={styles.sizeModalBrand}>
                    {sizeModalItem?.item?.product?.brand?.name}
                  </div>
                  <div className={styles.sizeModalName}>
                    {sizeModalItem?.item?.product?.name}
                  </div>
                </div>
                <div className={styles.sizeModalPrice}>
                  {formatAmount(
                    sizeModalItem?.item?.article?.price?.converted?.effective ??
                      sizeModalItem?.item?.article?.price?.base?.effective ??
                      sizeModalItem?.item?.price?.converted?.effective ??
                      sizeModalItem?.item?.price?.base?.effective
                  )}
                </div>
              </div>
            </div>
          </div>
        }
      >
        <div className={styles.sizeModalBody}>
          <div className={styles.sizeModalLabel}>
            {fetchedSizes.length
              ? t("resource.common.select_size")
              : t("resource.cart.product_not_available")}
          </div>
          {isSizesLoading ? (
            <div className={styles.sizeModalOptions}>
              {[0, 1, 2, 3].map((key) => (
                <Shimmer key={key} width="50px" height="50px" />
              ))}
            </div>
          ) : (
            <div className={styles.sizeModalOptions}>
              {fetchedSizes.map((option) => {
                const isUnavailable =
                  option?.is_available === false || option?.quantity === 0;
                const isSelected =
                  (selectedSize || sizeModalItem?.item?.article?.size) ===
                  option?.value;
                return (
                  <button
                    type="button"
                    key={option?.value || option?.display}
                    className={`${styles.sizeOption} ${
                      isSelected ? styles.sizeOptionSelected : ""
                    } ${isUnavailable ? styles.sizeOptionDisabled : ""}`}
                    disabled={isUnavailable || isCartUpdating}
                    onClick={() =>
                      setSelectedSize(
                        option?.value === sizeModalItem?.item?.article?.size
                          ? ""
                          : option?.value
                      )
                    }
                  >
                    {option?.display || option?.value}
                    {isUnavailable ? (
                      <svg aria-hidden="true">
                        <line x1="0" y1="100%" x2="100%" y2="0" />
                      </svg>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
          {sizeModalError ? (
            <div className={styles.sizeModalError}>{sizeModalError}</div>
          ) : null}
        </div>
        <button
          type="button"
          className={`${styles.sizeModalFooter} ${
            !selectedSize || isCartUpdating || sizeModalError
              ? styles.sizeModalFooterDisabled
              : ""
          }`}
          disabled={!selectedSize || isCartUpdating || !!sizeModalError}
          onClick={handleConfirmSizeChange}
        >
          <div className={styles.updateSizeButton}>
            {t("resource.facets.update")}
          </div>
        </button>
      </Modal>
      <Modal
        isOpen={!!bulkConfirmAction}
        closeDialog={() => {
          if (!isBulkActionPending) setBulkConfirmAction(null);
        }}
        containerClassName={styles.confirmModalContainer}
        headerClassName={styles.confirmModalHeader}
        title={
          bulkConfirmAction === "wishlist"
            ? tr(
                t,
                "resource.cart.move_all_wishlist_confirm_title",
                "Move all items to wishlist?"
              )
            : tr(
                t,
                "resource.cart.clear_cart_confirm_title",
                "Remove all items?"
              )
        }
      >
        <div className={styles.confirmModalBody}>
          <p>
            {bulkConfirmAction === "wishlist"
              ? tr(
                  t,
                  "resource.cart.move_all_wishlist_confirm_message",
                  "Are you sure you want to move all items to your wishlist?"
                )
              : tr(
                  t,
                  "resource.cart.clear_cart_confirm_message",
                  "Are you sure you want to remove all items from your cart?"
                )}
          </p>
          <div className={styles.confirmModalActions}>
            <button
              type="button"
              className={styles.confirmCancelBtn}
              disabled={isCartUpdating || isBulkActionPending}
              onClick={() => setBulkConfirmAction(null)}
            >
              {t("resource.facets.cancel")}
            </button>
            <button
              type="button"
              className={styles.confirmActionBtn}
              disabled={isCartUpdating || isBulkActionPending}
              onClick={handleConfirmBulkAction}
            >
              {isBulkActionPending && bulkConfirmAction === "wishlist"
                ? tr(
                    t,
                    "resource.cart.moving_to_wishlist",
                    "Moving to wishlist..."
                  )
                : t("resource.common.confirm")}
            </button>
          </div>
        </div>
      </Modal>
    </>
  );
};

export default Minicart;
