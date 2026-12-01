import React, { useState, useMemo, useEffect, useCallback } from "react";
import {
  useFPI,
  useGlobalTranslation,
  useNavigate,
  useGlobalStore,
} from "fdk-core/utils";
import { BlockRenderer } from "fdk-core/components";
import PriceBreakup from "@gofynd/theme-template/components/price-breakup/price-breakup";
import DeliveryLocation from "@gofynd/theme-template/page-layouts/cart/Components/delivery-location/delivery-location";
import Coupon from "@gofynd/theme-template/page-layouts/cart/Components/coupon/coupon";
import Comment from "@gofynd/theme-template/page-layouts/cart/Components/comment/comment";
import GstCard from "@gofynd/theme-template/page-layouts/cart/Components/gst-card/gst-card";
import ChipItem from "@gofynd/theme-template/page-layouts/cart/Components/chip-item/chip-item";
import ShareCart from "@gofynd/theme-template/page-layouts/cart/Components/share-cart/share-cart";
import StickyFooter from "@gofynd/theme-template/page-layouts/cart/Components/sticky-footer/sticky-footer";
import RemoveCartItem from "@gofynd/theme-template/page-layouts/cart/Components/remove-cart-item/remove-cart-item";
import "@gofynd/theme-template/pages/cart/cart.css";
import styles from "../styles/sections/cart-items.less";
import EmptyState from "../components/empty-state/empty-state";
import useCart from "../page-layouts/cart/useCart";
import useCartDeliveryLocation from "../page-layouts/cart/useCartDeliveryLocation";
import useCartShare from "../page-layouts/cart/useCartShare";
import useCartComment from "../page-layouts/cart/useCartComment";
import useCartGst from "../page-layouts/cart/useCartGst";
import useCartCoupon from "../page-layouts/cart/useCartCoupon";
import { useThemeFeature, useDeliverPromise, useSnackbar } from "../helper/hooks";
import EmptyCartIcon from "../assets/images/empty-cart.svg";
import RewardIcon from "../assets/images/rewards.svg";
import RewardBagIcon from "../assets/images/reward-bag.svg";
import StarIcon from "../assets/images/starIcon.svg";
import ErrorInfoIcon from "../assets/images/error-info-icon.svg";
import RadioIcon from "../assets/images/radio";
import { Skeleton } from "../components/core/skeletons";
import ChipItemSkeleton from "../components/cart/chip-item-skeleton";
import {
  formatLocale,
  convertUTCDateToLocalDate,
  translateDynamicLabel,
  exceedsCartQuantity,
  CART_CHECKOUT_MESSAGE,
} from "../helper/utils";

export function Component({ props, globalConfig = {}, blocks }) {
  const { t } = useGlobalTranslation("translation");
  const fpi = useFPI();
  const { showSnackbar } = useSnackbar();

  const { isCrossBorderOrder } = useThemeFeature({ fpi });
  const { getFormattedPromise } = useDeliverPromise({ fpi });

  const {
    isLoading,
    showCartShimmer,
    cartItemCount,
    isLoyaltyLoading,
    cartData,
    currencySymbol,
    isCartUpdating,
    isLoggedIn = false,
    cartItems,
    cartItemsWithActualIndex,
    breakUpValues,
    isAnonymous,
    isValid,
    isNotServicable,
    isOutOfStock,
    onUpdateCartItems,
    onValidateCartQuantity,
    isGstInput = true,
    isPlacingForCustomer,
    isRemoveModalOpen = false,
    isRemoving = false,
    isMovingToWishlist = false,
    isPromoModalOpen = false,
    customerCheckoutMode,
    checkoutMode,
    buybox = {},
    availableFOCount,
    applyRewardResponse,
    onApplyLoyaltyPoints,
    onGotoCheckout = () => {},
    onRemoveIconClick = () => {},
    onRemoveButtonClick = () => {},
    onWishlistButtonClick = () => {},
    onCloseRemoveModalClick = () => {},
    onPriceDetailsClick = () => {},
    updateCartCheckoutMode = () => {},
    onOpenPromoModal = () => {},
    onClosePromoModal = () => {},
    getFulfillmentOptions = () => {},
    fetchProductPrice = () => {},
  } = useCart(fpi);

  const isCartOverQuantityLimit = exceedsCartQuantity(cartData);
  useEffect(() => {
    if (isCartOverQuantityLimit) {
      showSnackbar(CART_CHECKOUT_MESSAGE, "error");
    }
  }, [isCartOverQuantityLimit]);
  const CART = useGlobalStore(fpi.getters.CART);
  const { cart_items } = CART || {};
  const cartItemsLoading = cart_items?.loading || false;
  const { cartOperationInProgress } =
    useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};

  const cartDeliveryLocation = useCartDeliveryLocation({ fpi });
  const cartShare = useCartShare({ fpi, cartData });
  const cartComment = useCartComment({ fpi, cartData });
  const cartGst = useCartGst({ fpi, cartData });
  const { availableCouponList, ...restCouponProps } = useCartCoupon({
    fpi,
    cartData,
  });
  const { app_features } = useGlobalStore(fpi.getters.CONFIGURATION) || {};
  const { order = {} } = app_features || {};

  const [sizeModal, setSizeModal] = useState(null);
  const [currentSizeModalSize, setCurrentSizeModalSize] = useState(null);
  const [removeItemData, setRemoveItemData] = useState(null);
  const [isLoyaltyChecked, setIsLoyaltyChecked] = useState(false);
  const userDetails = useGlobalStore(fpi.getters.USER_DATA);
  const navigate = useNavigate();

  const [firstWord, secondWord] = (cartData?.message || "").split(" ");

  const redirectToLogin = () => {
    navigate("/auth/login?redirectUrl=/cart/bag");
  };

  useEffect(() => {
    fpi.custom.setValue("currentStep", null);
  }, []);

  useEffect(() => {
    if (!cartData?.id) return;

    const savedLoyaltyChecked = localStorage.getItem(
      `isLoyaltyChecked_${cartData.id}`
    );

    if (savedLoyaltyChecked === "true") {
      setIsLoyaltyChecked(true);
      // onApplyLoyaltyPoints updates applyRewardResponse internally (see useCart),
      // so we only need to roll back the checkbox state if it fails on mount.
      onApplyLoyaltyPoints(true, false) // 👈 false = silent, no toast
        .catch((err) => {
          console.error("Failed to apply reward points on mount:", err);
          setIsLoyaltyChecked(false);
          localStorage.removeItem(`isLoyaltyChecked_${cartData.id}`);
        });
    }
  }, [cartData?.id]);

  useEffect(() => {
    if (cartData?.id) {
      // Clear loyalty state from old carts
      Object.keys(localStorage).forEach((key) => {
        if (
          key.startsWith("isLoyaltyChecked_") &&
          key !== `isLoyaltyChecked_${cartData.id}`
        ) {
          localStorage.removeItem(key);
        }
      });
    }
  }, [cartData?.id]);

  const handleLoyaltyCheckboxChange = async (event) => {
    const checked = event.target.checked;
    setIsLoyaltyChecked(checked);
    if (cartData?.id) {
      localStorage.setItem(`isLoyaltyChecked_${cartData.id}`, checked);
    }

    try {
      const response = await onApplyLoyaltyPoints(checked);
    } catch (error) {
      console.error("Failed to apply reward points:", error);
      setIsLoyaltyChecked(false);
    }
  };

  /**
   * Generates cart item keys consistently with the transformation logic
   * This matches the key generation in useCart.jsx
   */
  const generateItemKey = useCallback((item, index) => {
    const itemIndex = item?.article?.item_index ?? index;
    const storeUid = item?.article?.store?.uid ?? "";

    if (item?.key) {
      return `${item.key}_${storeUid}_${itemIndex}`;
    }

    if (item?.product?.uid && item?.article?.size) {
      const fulfillmentSlug =
        item?.article?.fulfillment_option?.slug || "standard-delivery";
      const fallbackKey = `${item.product.uid}_${item.article.size}_${fulfillmentSlug}`;
      return `${fallbackKey}_${storeUid}_${itemIndex}`;
    }

    return `item_${index}_${storeUid}_${itemIndex}`;
  }, []);

  // Use transformed cartItems if available, otherwise fallback to raw items array
  const cartItemsArray = useMemo(() => {
    const keys = Object.keys(cartItems || {});
    // If transformed items are empty but raw items exist, create keys from raw items
    if (keys.length === 0 && cartItemsWithActualIndex?.length > 0) {
      return cartItemsWithActualIndex.map((item, index) =>
        generateItemKey(item, index)
      );
    }
    return keys;
  }, [cartItems, cartItemsWithActualIndex, generateItemKey]);

  const sizeModalItemValue = cartItems && sizeModal && cartItems[sizeModal];

  useEffect(() => {
    const isOtherCustomer = blocks?.some(
      (block) => block?.type === "order_for_customer"
    );
    if (!isOtherCustomer && checkoutMode === "other") {
      updateCartCheckoutMode("self");
    }
  }, [checkoutMode, blocks]);

  const totalPrice = useMemo(
    () => breakUpValues?.display?.find((val) => val.key === "total")?.value,
    [breakUpValues]
  );

  const handleRemoveIconClick = (data) => {
    setRemoveItemData(data);
    onRemoveIconClick();
  };

  const isCartOperationInProgress =
    isRemoving ||
    isMovingToWishlist ||
    isCartUpdating ||
    !!cartOperationInProgress;
  const canShowEmptyState =
    !showCartShimmer && !cartItemsLoading && !isCartOperationInProgress;
  const hasItems = Array.isArray(cartData?.items) && cartData.items.length > 0;
  const isCartEmpty =
    !hasItems &&
    (cartItemCount === 0 ||
      cartData?.user_cart_items_count === 0 ||
      !cartData?.items?.length);
  if (canShowEmptyState && isCartEmpty) {
    return (
      <EmptyState
        Icon={
          <div className={styles.emptyCartIcon}>
            <EmptyCartIcon />
          </div>
        }
        title={t("resource.section.cart.empty_state_title")}
      />
    );
  }

  return (
    <div className="basePageContainer margin0auto">
      <div className={styles.cartMainContainer}>
        <div className={styles.cartWrapper}>
          <div className={styles.cartItemPriceSummaryDetails}>
            {blocks?.map((block, index) => {
              const key = `${block.type}_${index}`;
              switch (block.type) {
                case "delivery_header":
                  return (
                    <DeliveryLocation
                      {...cartDeliveryLocation}
                      isGuestUser={!isLoggedIn}
                      acceptOrder={order?.enabled}
                    />
                  );

                case "cart_items": {
                  const rawLimitedStockLabel =
                    block?.props?.limited_stock_label?.value;
                  const resolvedLimitedStockLabel = (() => {
                    if (!rawLimitedStockLabel)
                      return t("resource.common.limited_stock_label");
                    if (rawLimitedStockLabel.startsWith("t:"))
                      return t(rawLimitedStockLabel.slice(2));
                    return rawLimitedStockLabel;
                  })();
                  return (
                    <div className={styles.cartItemDetailsContainer}>
                      <div className={styles.cartTitleContainer}>
                        <div className={styles.bagDetailsContainer}>
                          <span className={styles.bagCountHeading}>
                            {t("resource.section.cart.your_bag")}
                          </span>
                          <span className={styles.bagCount}>
                            {showCartShimmer ? (
                              <Skeleton height={17} width={60} />
                            ) : (
                              <>
                                (
                                {(() => {
                                  const itemCount =
                                    cartData?.user_cart_items_count ||
                                    cartItemsArray?.length ||
                                    0;
                                  return `${itemCount} ${
                                    itemCount > 1
                                      ? t("resource.common.items")
                                      : t("resource.common.item")
                                  }`;
                                })()}
                                )
                              </>
                            )}
                          </span>
                        </div>
                        {!!block?.props?.show_share_bag?.value && (
                          <div className={styles.shareCartTablet}>
                            <ShareCart {...cartShare} />
                          </div>
                        )}
                      </div>
                      {showCartShimmer ||
                      ((isRemoving || isMovingToWishlist) && isCartUpdating) ? (
                        Array(2)
                          .fill()
                          .map((_, idx) => <ChipItemSkeleton key={idx} />)
                      ) : (
                        <>
                          {cartItemsArray?.length > 0 && (
                            <>
                              {!order?.enabled && (
                                <div className={`${styles.minCartContainer}`}>
                                  <div
                                    className={`${styles.minCartValidBox} ${styles.notAcceptingOrder}`}
                                  >
                                    <span className={styles.errorIcon}>
                                      <ErrorInfoIcon />
                                    </span>
                                    <span className={styles.errMsg}>
                                      {translateDynamicLabel(
                                        order?.message,
                                        t
                                      ) ||
                                        t(
                                          "resource.common.order_not_accepting"
                                        )}
                                    </span>
                                  </div>
                                </div>
                              )}
                              {firstWord === "Minimum" &&
                                secondWord === "order" && (
                                  <div className={styles.minCartContainer}>
                                    <div className={styles.minCartValidBox}>
                                      <span>
                                        {translateDynamicLabel(
                                          cartData?.message,
                                          t
                                        )}
                                      </span>
                                      <span
                                        className={styles.continueBtn}
                                        onClick={() => navigate("/")}
                                      >
                                        {t("resource.common.continue_shopping")}
                                      </span>
                                    </div>
                                  </div>
                                )}
                              {cartItemsArray?.map((singleItem, itemIndex) => {
                                // Get item from transformed cartItems, or fallback to raw items array
                                const singleItemDetails =
                                  cartItems?.[singleItem] ||
                                  cartItemsWithActualIndex?.find(
                                    (item, idx) =>
                                      generateItemKey(item, idx) === singleItem
                                  );

                                // Safety check: skip rendering if item details are not found
                                if (!singleItemDetails) {
                                  return null;
                                }

                                const productImage =
                                  singleItemDetails?.product?.images?.length >
                                    0 &&
                                  singleItemDetails?.product?.images[0]?.url?.replace(
                                    "original",
                                    "resize-w:250"
                                  );

                                const currentSize =
                                  singleItemDetails?.article?.size;
                                return (
                                  <ChipItem
                                    key={`${singleItemDetails?.key}_${singleItemDetails?.article?.store?.uid}_${singleItemDetails?.article?.item_index}`}
                                    isCartUpdating={isCartUpdating}
                                    isDeliveryPromise={true}
                                    isSoldBy={true}
                                    singleItemDetails={singleItemDetails}
                                    productImage={productImage}
                                    globalConfig={globalConfig}
                                    onUpdateCartItems={onUpdateCartItems}
                                    onValidateCartQuantity={onValidateCartQuantity}
                                    currentSize={currentSize}
                                    itemIndex={itemIndex}
                                    sizeModalItemValue={sizeModalItemValue}
                                    currentSizeModalSize={currentSizeModalSize}
                                    setCurrentSizeModalSize={
                                      setCurrentSizeModalSize
                                    }
                                    setSizeModal={setSizeModal}
                                    sizeModal={sizeModal}
                                    singleItem={singleItem}
                                    cartItems={cartItems}
                                    buybox={buybox}
                                    availableFOCount={availableFOCount}
                                    cartItemsWithActualIndex={
                                      cartItemsWithActualIndex
                                    }
                                    onRemoveIconClick={handleRemoveIconClick}
                                    isPromoModalOpen={isPromoModalOpen}
                                    onOpenPromoModal={onOpenPromoModal}
                                    onClosePromoModal={onClosePromoModal}
                                    getFulfillmentOptions={
                                      getFulfillmentOptions
                                    }
                                    pincode={cartDeliveryLocation?.pincode}
                                    isCartValid={isValid}
                                    inValidCartMsg={cartData?.message}
                                    isLimitedStock={
                                      block?.props?.is_limited_stock?.value ??
                                      true
                                    }
                                    limitedStockLabel={
                                      resolvedLimitedStockLabel
                                    }
                                    getDeliveryPromise={(promise) =>
                                      getFormattedPromise(promise?.iso)
                                    }
                                  />
                                );
                              })}
                            </>
                          )}
                        </>
                      )}
                    </div>
                  );
                }

                case "coupon":
                  return (
                    // !!availableCouponList?.length && (
                    <Coupon
                      key={key}
                      availableCouponList={availableCouponList}
                      {...restCouponProps}
                      currencySymbol={currencySymbol}
                      currencyCode={cartData?.currency?.code}
                    />
                    // )
                  );

                case "loyalty_points":
                  return (
                    <div className={styles.loyaltyWrapper}>
                      <div className={styles.loyaltyCard}>
                        <section className={styles.rewardsTitle}>
                          LOYALTY BENEFITS
                        </section>
                        <div className={styles.rewardsContainer}>
                          <RewardIcon className={styles.Icon} />
                          <div>
                            <div className={styles.loyaltyMainText}>
                              {
                                cartData?.breakup_values?.loyalty_points
                                  ?.earn_title
                              }
                            </div>
                            <div className={styles.loyaltySubText}>
                              You’ll earn{" "}
                              {cartData?.breakup_values?.loyalty_points
                                ?.earn_points || 0}{" "}
                              points from this order!
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className={styles.loyaltyCard}>
                        <div className={styles.rewardsContainer}>
                          <StarIcon className={styles.Icon} />
                          <div>
                            <div className={styles.loyaltyMainText}>
                              You’ve{" "}
                              {
                                cartData?.breakup_values?.loyalty_points
                                  ?.total_points
                              }{" "}
                              points
                            </div>
                            <div className={styles.loyaltySubText}>
                              Save additional ₹
                              {cartData?.breakup_values?.loyalty_points?.amount}
                            </div>
                          </div>
                        </div>

                        <label className={styles.loyaltyPointsTitle}>
                          <input
                            type="checkbox"
                            checked={isLoyaltyChecked}
                            onChange={handleLoyaltyCheckboxChange}
                            className={styles.loyaltyCheckbox}
                            disabled={
                              !isLoggedIn ||
                              cartData?.breakup_values?.loyalty_points
                                ?.total_points <= 0
                            }
                          />
                          {cartData?.breakup_values?.loyalty_points?.points === cartData?.breakup_values?.loyalty_points?.total_points
                            ? t("resource.cart.redeem_all_available_points")
                            : t("resource.cart.redeem_points", {
                                count:
                                  cartData?.breakup_values?.loyalty_points
                                    ?.points,
                              })}
 
                        </label>
                      </div>
                      <div
                        className={`${styles.loyaltyCard} ${styles.lastCard}`}
                      >
                        <div className={styles.rewardsContainer}>
                          <RewardBagIcon className={styles.Icon} />
                          <div>
                            <div className={styles.loyaltyMainText}>
                              {cartData?.breakup_values?.loyalty_points?.title}
                            </div>
                            <div className={styles.loyaltySubText}>
                              You’ll redeem{" "}
                              {cartData?.breakup_values?.loyalty_points?.points}{" "}
                              points for this order and save ₹
                              {cartData?.breakup_values?.loyalty_points?.amount}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );

                case "comment":
                  return <Comment key={key} {...cartComment} />;

                case "gst_card":
                  return (
                    <React.Fragment key={key}>
                      {showCartShimmer ? (
                        <Skeleton
                          className={styles.gstCardLoader}
                          height="100%"
                        />
                      ) : (
                        <>
                          {isGstInput && (
                            <GstCard
                              {...cartGst}
                              currencySymbol={currencySymbol}
                              key={cartData}
                            />
                          )}
                        </>
                      )}
                    </React.Fragment>
                  );

                case "price_breakup":
                  return (
                    <div className={styles.priceBreakupCartWrapper}>
                      <PriceBreakup
                        key={key}
                        breakUpValues={breakUpValues?.display || []}
                        cartItemCount={
                          cartData?.user_cart_items_count ||
                          cartItemsArray?.length ||
                          0
                        }
                        currencySymbol={currencySymbol}
                        isInternationalTaxLabel={isCrossBorderOrder}
                        isLoading={showCartShimmer}
                        showTotalDiscount={
                          globalConfig?.show_cart_discount_preview !== false
                        }
                      />
                    </div>
                  );
                case "order_for_customer":
                  return (
                    <React.Fragment key={key}>
                      {isPlacingForCustomer && (
                        <div
                          className={styles.checkoutContainer}
                          onClick={() => updateCartCheckoutMode()}
                        >
                          <RadioIcon
                            checked={customerCheckoutMode === "other"}
                          />
                          <span>
                            {" "}
                            {t("resource.section.cart.order_on_behalf")}
                          </span>
                        </div>
                      )}
                    </React.Fragment>
                  );
                case "checkout_buttons":
                  return (
                    <React.Fragment key={key}>
                      {showCartShimmer ? (
                        <>
                          <Skeleton
                            height={48}
                            className={styles.buttonLoader}
                          />
                          <Skeleton
                            height={48}
                            className={styles.buttonLoader}
                          />
                        </>
                      ) : (
                        <>
                          {!isLoggedIn ? (
                            <>
                              <button
                                className={styles.priceSummaryLoginButton}
                                onClick={redirectToLogin}
                              >
                                {t("resource.auth.login.login_caps")}
                              </button>
                              {isAnonymous && (
                                <button
                                  className={styles.priceSummaryGuestButton}
                                  disabled={
                                    !isValid ||
                                    isOutOfStock ||
                                    isNotServicable ||
                                    !order?.enabled
                                  }
                                  onClick={onGotoCheckout}
                                >
                                  {t(
                                    "resource.section.cart.continue_as_guest_caps"
                                  )}
                                </button>
                              )}
                            </>
                          ) : (
                            <button
                              className={styles.priceSummaryLoginButton}
                              disabled={
                                !isValid ||
                                isOutOfStock ||
                                isNotServicable ||
                                !order?.enabled
                              }
                              onClick={onGotoCheckout}
                            >
                              {t("resource.section.cart.checkout_button_caps")}
                            </button>
                          )}
                        </>
                      )}
                    </React.Fragment>
                  );

                case "share_cart":
                  return (
                    <div key={key} className={styles.shareCartDesktop}>
                      <ShareCart showCard={true} {...cartShare} />
                    </div>
                  );

                case "extension-binding":
                  return <BlockRenderer key={key} block={block} />;

                case "customSection":
                  return <BlockRenderer key={key} block={block} />;

                default:
                  return <div key={key}>Invalid block</div>;
              }
            })}
          </div>
        </div>
        {props?.show_sticky_footer?.value && (
          <StickyFooter
            isLoggedIn={isLoggedIn}
            isValid={isValid}
            isOutOfStock={isOutOfStock}
            isNotServicable={isNotServicable}
            isAnonymous={isAnonymous}
            totalPrice={totalPrice}
            currencySymbol={currencySymbol}
            onLoginClick={redirectToLogin}
            onCheckoutClick={onGotoCheckout}
            onPriceDetailsClick={onPriceDetailsClick}
            order={order}
          />
        )}
        <RemoveCartItem
          isOpen={isRemoveModalOpen}
          cartItem={removeItemData?.item}
          globalConfig={globalConfig}
          isRemoving={isRemoving}
          isMovingToWishlist={isMovingToWishlist}
          onRemoveButtonClick={() => onRemoveButtonClick(removeItemData)}
          onWishlistButtonClick={() => onWishlistButtonClick(removeItemData)}
          onCloseDialogClick={onCloseRemoveModalClick}
        />
      </div>
    </div>
  );
}

export const settings = {
  label: "Cart Items",
  props: [
    {
      type: "checkbox",
      id: "show_sticky_footer",
      default: true,
      label: "Show sticky footer",
      info: "Enabling this on Cart Left Panel will display Checkout button multiple times on mobile",
    },
  ],
  blocks: [
    {
      type: "delivery_header",
      name: "Delivery Header",
      props: [],
    },
    {
      type: "cart_items",
      name: "Cart Items",
      props: [
        {
          type: "checkbox",
          id: "show_share_bag",
          default: true,
          label: "Show share bag (Mobile/Tablet)",
          info: "This option displays the Share Bag button only on mobile and tablet views.",
        },
        {
          type: "checkbox",
          id: "is_limited_stock",
          label: "t:resource.common.is_limited_stock",
          default: true,
        },
        {
          type: "text",
          id: "limited_stock_label",
          label: "t:resource.common.limited_stock_label",
          default: "t:resource.default_values.limited_stock_label",
          info: "t:resource.common.limited_stock_info",
        },
      ],
    },
    {
      type: "coupon",
      name: "t:resource.sections.cart_landing.coupon",
      props: [],
    },
    {
      type: "loyalty_points",
      name: "t:resource.sections.cart_landing.loyalty_points",
      props: [],
    },
    {
      type: "comment",
      name: "t:resource.sections.cart_landing.comment",
      props: [],
    },
    {
      type: "gst_card",
      name: "t:resource.sections.cart_landing.gst_card",
      props: [
        {
          type: "header",
          value: "t:resource.sections.cart_landing.orders_india_only",
        },
      ],
    },
    {
      type: "price_breakup",
      name: "t:resource.sections.cart_landing.price_breakup",
      props: [],
    },
    // {
    //   type: "order_for_customer",
    //   name: "Behalf of customer",
    //   props: [],
    // },
    {
      type: "checkout_buttons",
      name: "t:resource.sections.cart_landing.login_checkout_buttons",
      props: [],
    },
    {
      type: "share_cart",
      name: "Share Cart (Desktop)",
      props: [],
      info: "This will appear only on desktop view.",
    },
  ],
  preset: {
    blocks: [
      {
        name: "t:resource.sections.cart_landing.coupon",
      },
      {
        name: "t:resource.sections.cart_landing.loyalty_points",
      },
      {
        name: "t:resource.sections.cart_landing.comment",
      },
      {
        name: "t:resource.sections.cart_landing.gst_card",
      },
      // {
      //   name: "Behalf of customer",
      // },
      {
        name: "t:resource.sections.cart_landing.price_breakup",
      },
      {
        name: "t:resource.sections.cart_landing.login_checkout_buttons",
      },
      {
        name: "t:resource.sections.cart_landing.share_cart",
      },
    ],
  },
};

export default Component;
