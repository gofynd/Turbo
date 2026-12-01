import React, { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  CART_DETAILS,
  CART_UPDATE,
  CART_META_UPDATE,
  APPLY_REWARD_POINTS,
} from "../../queries/cartQuery";
import {
  useAccounts,
  useWishlist,
  useSnackbar,
  useThemeConfig,
  useThemeFeature,
} from "../../helper/hooks";
import useInternational from "../../components/header/useInternational";
import useHeader from "../../components/header/useHeader";
import {
  FULFILLMENT_OPTIONS,
  GET_PRODUCT_SIZES,
  PRODUCT_SIZE_PRICE,
} from "../../queries/pdpQuery";
import {
  useGlobalStore,
  useNavigate,
  useGlobalTranslation,
} from "fdk-core/utils";
import {
  translateDynamicLabel,
  rejectsQuantityUpdate,
  exceedsCartQuantity,
  CART_QUANTITY_MESSAGE,
  CART_CHECKOUT_MESSAGE,
  withCartQuantityLock,
  readCurrentCart,
} from "../../helper/utils";
import {
  getHeaderCountrySwitch,
  getCartAddressIdForCountry,
} from "../../helper/header-country-switch";

/**
 * Generates a consistent key for cart items to ensure reliable item identification
 * @param {Object} item - The cart item object
 * @param {number} index - The array index as fallback
 * @returns {string} A unique key for the cart item
 */
function generateCartItemKey(item, index = 0) {
  const itemIndex = item?.article?.item_index ?? index;
  const storeUid = item?.article?.store?.uid ?? "";

  // Primary: Use the key from API if available
  if (item?.key) {
    return `${item.key}_${storeUid}_${itemIndex}`;
  }

  // Fallback: Construct key from product and article data
  if (item?.product?.uid && item?.article?.size) {
    const fulfillmentSlug =
      item?.article?.fulfillment_option?.slug || "standard-delivery";
    const fallbackKey = `${item.product.uid}_${item.article.size}_${fulfillmentSlug}`;
    return `${fallbackKey}_${storeUid}_${itemIndex}`;
  }

  // Last resort: Use index-based key to ensure item is always included
  return `item_${index}_${storeUid}_${itemIndex}`;
}

function buildRemoveCartLinePayload(itemDetails, index = 0) {
  const itemIndex = itemDetails?.article?.item_index ?? index;
  const itemSize = itemDetails?.article?.size;
  const customJsonKey = "_custom_json";
  const customJson = itemDetails?.article?.[customJsonKey];
  const cartItem = {
    article_id: `${itemDetails?.product?.uid}_${itemSize}`,
    item_id: itemDetails?.product?.uid,
    item_size: itemSize,
    item_index: itemIndex,
    quantity: 0,
    identifiers: {
      identifier: itemDetails?.identifiers?.identifier,
    },
    fulfillment_option_slug: itemDetails?.article?.fulfillment_option?.slug,
  };
  if (customJson && Object.keys(customJson).length > 0) {
    cartItem[customJsonKey] = customJson;
  }
  return cartItem;
}

export function fetchCartDetails(fpi, payload = {}) {
  const defaultPayload = {
    buyNow: false,
    includeAllItems: true,
    includeBreakup: true,
    includeCodCharges: true,
    ...payload,
  };
  return fpi?.executeGQL?.(CART_DETAILS, defaultPayload, { skipCache: true });
}

const useCart = (fpi, isActive = true, options = {}) => {
  const { onCartUpdated } = options;
  const { t } = useGlobalTranslation("translation");
  const [searchParams] = useSearchParams();
  const CART = useGlobalStore(fpi.getters.CART);
  const appFeatures = useGlobalStore(fpi.getters.APP_FEATURES);
  const buybox = appFeatures?.buybox;
  const { i18nDetails, countryDetails, deliveryLocationStr } = useInternational(
    { fpi }
  );
  const isLoggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const page = useGlobalStore(fpi.getters.PAGE) || {};
  const { sections = [] } = page || {};
  const { cartItemCount } = useHeader(fpi);
  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { selectedAddress, cartQuantityValidationPending = false } =
    useGlobalStore(fpi.getters.CUSTOM_VALUE) || {};
  const [isLoading, setIsLoading] = useState(true);
  const [isCartUpdating, setIsCartUpdating] = useState(false);
  const [modeLoading, setIsModeLoading] = useState(false);
  const [applyRewardResponse, setApplyRewardResponse] = useState(null);
  const [currentCartId, setCurrentCartId] = useState(null);
  const [isRewardApplied, setIsRewardApplied] = useState(false); // ← NEW
  const [frozenCartItems, setFrozenCartItems] = useState(null);

  const { buy_now_cart_items, cart_items, cart_items_count } = CART || {};
  const {
    breakup_values,
    loading: cartItemsLoading,
    items,
    id: cartId,
  } = cart_items || {};
  const { loading: buyNowCartItemsLoading } = buy_now_cart_items || {};
  const { loading: cartItemsCountLoading } = cart_items_count || {};
  const [isRemoveModalOpen, setIsRemoveModalOpen] = useState(false);
  const [isRemoving, setIsRemoving] = useState(false);
  const [isMovingToWishlist, setIsMovingToWishlist] = useState(false);
  const [isPromoModalOpen, setIsPromoModalOpen] = useState(false);
  const [customerCheckoutMode, setCustomerCheckoutMode] = useState("");

  const { openLogin } = useAccounts({ fpi });
  const { addToWishList, addManyToWishlist } = useWishlist({ fpi });
  const { isServiceability } = useThemeFeature({ fpi });
  const { globalConfig } = useThemeConfig({ fpi });
  // The header renders the "Deliver to" modal on cart pages only when it
  // keeps its full navigation there (see header.jsx hideNavList).
  const canAskLocationOnCart =
    isServiceability && !globalConfig?.show_secondary_header_on_checkout;

  const buyNow = JSON.parse(searchParams?.get("buy_now") || "false");

  useEffect(() => {
    if (typeof document === "undefined") {
      return;
    }

    const hasRightPanelCartItemsSection = sections
      ?.filter((section) => section.canvas === "right_panel")
      ?.some(({ name }) => name === "cart-items");

    if (!hasRightPanelCartItemsSection) {
      return;
    }

    const element = document.getElementById("cart-landing-right-panel");
    if (!element) {
      return;
    }

    const shouldHideRightPanel = cart_items?.items?.length === 0;

    // Hide right panel only while cart is truly empty, and re-show it once items are loaded.
    // This prevents the panel from staying hidden when cart data arrives slightly later
    // (e.g., in incognito or slower environments).
    element.style.display = shouldHideRightPanel ? "none" : "";
  }, [sections, cart_items]);

  useEffect(() => {
    if (!isActive) return;
    // Only show full loading state on initial load (no cart items yet)
    // For subsequent refetches (e.g., after pincode change), keep showing existing cart
    // This prevents the "flash of empty cart" issue after login
    const hasExistingCartData = items && items.length > 0;
    if (!hasExistingCartData) {
      setIsLoading(true);
    }
    fetchCartDetails(fpi, { buyNow }).then(() => setIsLoading(false));
  }, [fpi, i18nDetails?.currency?.code, deliveryLocationStr, isActive]);

  const isAnonymous = appFeatures?.landing_page?.continue_as_guest;
  const isGstInput =
    appFeatures?.cart?.gst_input && countryDetails?.iso2 === "IN";
  // disabling isPlacingForCustomer feature now as flow is not decided yet, please remove && false once need to be enabled.
  const isPlacingForCustomer = appFeatures?.cart?.placing_for_customer;
  const checkoutMode = cart_items?.checkout_mode ?? "";

  useEffect(() => {
    setCustomerCheckoutMode(checkoutMode);
  }, [cart_items]);

  useEffect(() => {
    if (cartId && cartId !== currentCartId) {
      setCurrentCartId(cartId);
      setIsRewardApplied(false);
      localStorage.removeItem(`loyaltyToastShown_${cartId}`);
    }
  }, [cartId]);

  const cartItemsByItemId = useMemo(() => {
    if (!items || items.length === 0) {
      return {};
    }

    const cartItemsObj = {};
    items.forEach((singleItem, index) => {
      const finalKey = generateCartItemKey(singleItem, index);
      cartItemsObj[finalKey] = singleItem;
    });

    return cartItemsObj;
  }, [items]);

  const isOutOfStock = useMemo(() => {
    const outofstock = items?.find(
      (item) => item?.availability?.out_of_stock === true
    );
    return !!outofstock;
  }, [items]);

  const isNotServicable = useMemo(() => {
    const notservicable = items?.find(
      (item) => item?.availability?.deliverable === false
    );
    return !!notservicable;
  }, [items]);

  const currencySymbol = useMemo(
    () =>
      cart_items?.breakup_values?.display?.[0]?.currency_symbol ||
      cart_items?.currency?.symbol ||
      "₹",
    [cart_items]
  );

  const onApplyLoyaltyPoints = async (isChecked, showToast = true) => {
    setIsLoyaltyLoading(true);
    setIsCartUpdating(true);

    const payload = {
      includeItems: true,
      includeBreakup: true,
      cartId: cartId,
      redeemPoints: { redeem_points: isChecked },
    };

    try {
      const res = await fpi.executeGQL(APPLY_REWARD_POINTS, payload, {
        skipStoreUpdate: false,
      });

      const data = res?.data?.applyLoyaltyPoints;
      setApplyRewardResponse(data);

      if (data?.success) {
        setIsRewardApplied(isChecked);

        const toastKey = `loyaltyToastShown_${cartId}`;

        if (isChecked) {
          if (showToast && !localStorage.getItem(toastKey)) {
            showSnackbar(
              data.message || "Reward points applied successfully",
              "success"
            );
            localStorage.setItem(toastKey, "true");
          }
        } else {
          if (showToast) {
            showSnackbar("Reward points removed", "success");
          }
          localStorage.removeItem(toastKey);
        }

        await fetchCartDetails(fpi);
      } else {
        let errorMsg = "Could not update reward points";
        if (Array.isArray(res?.errors) && res.errors.length > 0) {
          errorMsg = res.errors[0]?.message || errorMsg;
        } else if (Array.isArray(data?.errors) && data.errors.length > 0) {
          errorMsg = data.errors[0]?.message || errorMsg;
        }
        showSnackbar(errorMsg, "error");
      }
    } catch (err) {
      console.error("ApplyRewardPoints error", err);
      showSnackbar("Something went wrong", "error");
    } finally {
      setIsCartUpdating(false);
      setIsLoyaltyLoading(false);
    }
  };

  function updateCartItems(
    event,
    itemDetails,
    itemSize,
    totalQuantity,
    itemIndex,
    operation,
    moveToWishList = false,
    isSizeUpdate = false,
    foSlug = ""
  ) {
    if (event) {
      event.stopPropagation();
    }
    if (
      operation !== "remove_item" &&
      rejectsQuantityUpdate(cart_items, itemDetails?.quantity, totalQuantity)
    ) {
      showSnackbar(CART_QUANTITY_MESSAGE, "error");
      return { success: false, message: CART_QUANTITY_MESSAGE };
    }
    setIsCartUpdating(true);
    setGlobalCartBusy(true);

    // Compute customJson early so we can use it for the freeze decision below
    const customJsonKey = "_custom_json";
    const customJson = itemDetails?.article?.[customJsonKey];
    const isCustomizedItem = !!(
      customJson && Object.keys(customJson).length > 0
    );

    // Freeze the current cart items snapshot for size updates OR any update to a
    // customized item. Customized items use force_new_line_item on the server, which
    // causes the mutation response to contain a transient extra-item state before
    // fetchCartDetails corrects the store to the true item count.
    // CRITICAL: Only freeze if not already frozen to prevent stale snapshots
    const shouldFreezeCart = isSizeUpdate || isCustomizedItem;
    if (shouldFreezeCart && !frozenCartItems) {
      setFrozenCartItems(cartItemsByItemId);
    }

    try {
      const cartItem = {
        article_id: `${itemDetails?.product?.uid}_${itemSize}`,
        item_id: itemDetails?.product?.uid,
        item_size: itemSize,
        item_index: itemIndex,
        quantity: totalQuantity,
        identifiers: {
          identifier: itemDetails?.identifiers?.identifier,
        },
        fulfillment_option_slug:
          foSlug || itemDetails?.article?.fulfillment_option?.slug,
      };
      if (isCustomizedItem) {
        cartItem[customJsonKey] = customJson;
      }
      const payload = {
        b: true,
        i: true,
        buyNow,
        updateCartRequestInput: {
          items: [cartItem],
          operation,
        },
      };

      return withCartQuantityLock(fpi, async () => {
        const latestCart = await readCurrentCart(fpi, { buyNow });
        const currentItem = latestCart.items.find((item) =>
          item.identifiers?.identifier != null &&
          item.identifiers.identifier === itemDetails.identifiers?.identifier
        ) || latestCart.items[itemIndex];
        if (
          operation !== "remove_item" &&
          (!currentItem || rejectsQuantityUpdate(latestCart, currentItem.quantity, totalQuantity))
        ) {
          throw new Error(CART_QUANTITY_MESSAGE);
        }
        const response = await fpi.executeGQL(CART_UPDATE, payload, {
          skipStoreUpdate: shouldFreezeCart,
          skipCache: true,
        });
        if (response?.data?.updateCart?.success) {
          await fetchCartDetails(fpi, { buyNow });
        }
        return response;
      })
        .then((res) => {
          return res;
        })
        .then(async (res) => {
          const updateResponse = res?.data?.updateCart;

          if (updateResponse?.success) {
            if (!moveToWishList) {
              showSnackbar(
                translateDynamicLabel(updateResponse?.message, t) ||
                  t("resource.cart.cart_update_success"),
                "success"
              );
            }

            if (isRewardApplied) {
              await onApplyLoyaltyPoints(true, false);
            }

            if (typeof onCartUpdated === "function") {
              await onCartUpdated({
                cartId: cartId || cart_items?.id,
                buyNow,
                operation,
                item: itemDetails,
              });
            }
          } else if (!isSizeUpdate) {
            showSnackbar(
              translateDynamicLabel(updateResponse?.message, t) ||
                t("resource.cart.cart_update_success"),
              "error"
            );
          }

          // Unfreeze after fetchCartDetails has updated the store with correct items
          if (shouldFreezeCart) {
            setFrozenCartItems(null);
          }

          return updateResponse;
        })

        .catch((error) => {
          console.error(error);
          showSnackbar(error.message, "error");
          if (shouldFreezeCart) {
            setFrozenCartItems(null);
          }
          return { success: false, message: error.message };
        })
        .finally(() => {
          setIsCartUpdating(false);
          setGlobalCartBusy(false);
        });
    } catch (error) {
      console.log(error);
      if (shouldFreezeCart) {
        setFrozenCartItems(null);
      }
      setIsCartUpdating(false);
      setGlobalCartBusy(false);
    }
  }

  async function gotoCheckout() {
    if (exceedsCartQuantity(cart_items)) {
      showSnackbar(CART_CHECKOUT_MESSAGE, "error");
      return;
    }
    const cartId = cart_items?.id;
    if (!cartId) {
      navigate("/cart/bag");
      return;
    }

    // After a header country switch the cart's stored address belongs to the
    // previous country. A guest first chooses a location for the new country
    // here, so items that cannot be delivered there are flagged on the cart.
    const switchedCountryIso = getHeaderCountrySwitch(fpi);
    if (
      switchedCountryIso &&
      canAskLocationOnCart &&
      !isLoggedIn &&
      !selectedAddress
    ) {
      fpi.custom.setValue("serviceabilityModalSource", "manual");
      fpi.custom.setValue("serviceabilityModalDismissed", false);
      fpi.custom.setValue("isServiceabilityModalOpen", true);
      return;
    }

    // Checkout can collect an address when none has been selected on the cart.
    const addressId =
      selectedAddress?.id || getCartAddressIdForCountry(fpi, cart_items);
    const checkoutParams = new URLSearchParams({ id: cartId });
    if (!addressId) {
      navigate(`/cart/checkout?${checkoutParams.toString()}`);
      return;
    }

    checkoutParams.set("address_id", addressId);
    navigate(`/cart/checkout?${checkoutParams.toString()}`, {
      state: {
        autoNaviagtedFromCart: true,
        addrId: addressId,
      },
    });
  }

  function openRemoveModal() {
    setIsRemoveModalOpen(true);
  }

  function closeRemoveModal() {
    setIsRemoveModalOpen(false);
    setIsRemoving(false);
    setIsMovingToWishlist(false);
  }

  function setGlobalCartBusy(busy) {
    fpi.custom.setValue("cartOperationInProgress", busy);
  }

  function handleRemoveItem(data, moveToWishList) {
    if (!data) {
      return;
    }
    const { item, size, index } = data;

    if (!moveToWishList) {
      setIsRemoving(true);
    }
    setGlobalCartBusy(true);

    setTimeout(() => {
      setIsRemoveModalOpen(false);

      updateCartItems(
        null,
        item,
        size,
        0,
        index,
        "remove_item",
        moveToWishList
      ).finally(() => {
        setIsRemoving(false);
        setIsCartUpdating(false);
        setGlobalCartBusy(false);
      });
    }, 150);
  }
  const handleMoveToWishlist = (data) => {
    if (!data) {
      return;
    }

    if (isLoggedIn) {
      setIsMovingToWishlist(true);
      setIsCartUpdating(true);
      setGlobalCartBusy(true);
      addToWishList(data.item.product)
        .then(() => {
          handleRemoveItem(data, true);
        })
        .catch(() => {
          setIsCartUpdating(false);
          setIsMovingToWishlist(false);
          setGlobalCartBusy(false);
        })
        .finally(() => {
          setTimeout(() => {
            setIsMovingToWishlist(false);
          }, 200);
        });
    } else {
      closeRemoveModal();
      openLogin();
    }
  };

  async function clearEntireCart({ suppressSuccessSnackbar = false } = {}) {
    if (!items?.length) {
      return true;
    }
    setIsCartUpdating(true);
    setGlobalCartBusy(true);
    try {
      const payload = {
        b: true,
        i: true,
        buyNow,
        updateCartRequestInput: {
          items: items.map((itemDetails, index) =>
            buildRemoveCartLinePayload(itemDetails, index)
          ),
          operation: "remove_item",
        },
      };

      const res = await fpi.executeGQL(CART_UPDATE, payload, {
        skipStoreUpdate: false,
      });
      const lastResponse = res?.data?.updateCart;

      if (!lastResponse?.success) {
        showSnackbar(
          translateDynamicLabel(lastResponse?.message, t) ||
            t("resource.cart.failed_to_action_cart", { action: "clear" }),
          "error"
        );
        return false;
      }

      if (!suppressSuccessSnackbar) {
        showSnackbar(
          translateDynamicLabel(lastResponse?.message, t) ||
            t("resource.cart.cart_cleared_success"),
          "success"
        );
      }
      await fetchCartDetails(fpi, { buyNow });
      if (isRewardApplied) {
        await onApplyLoyaltyPoints(true, false);
      }
      return true;
    } catch (err) {
      console.error(err);
      showSnackbar(
        t("resource.cart.failed_to_action_cart", { action: "clear" }),
        "error"
      );
      return false;
    } finally {
      setIsCartUpdating(false);
      setGlobalCartBusy(false);
    }
  }

  async function handleMoveAllToWishlist() {
    if (!items?.length) {
      return false;
    }
    if (!isLoggedIn) {
      openLogin();
      return false;
    }
    setIsMovingToWishlist(true);
    setIsCartUpdating(true);
    setGlobalCartBusy(true);
    try {
      const uniqueProducts = [
        ...new Map(
          items
            .filter((item) => item?.product?.uid)
            .map((item) => [item.product.uid, item.product])
        ).values(),
      ];
      const { success } = await addManyToWishlist(uniqueProducts);
      if (!success) {
        // Never clear the cart unless every product is confirmed in the
        // wishlist — otherwise a failed mutation silently discards the items.
        showSnackbar(
          t("resource.cart.failed_to_action_cart", { action: "update" }),
          "error"
        );
        return false;
      }
      const cleared = await clearEntireCart({ suppressSuccessSnackbar: true });
      if (cleared) {
        const messageKey = "resource.cart.all_moved_to_wishlist";
        const translatedMessage = t(messageKey);
        showSnackbar(
          !translatedMessage || translatedMessage === messageKey
            ? "All items moved to wishlist"
            : translatedMessage,
          "success"
        );
      }
      return cleared;
    } catch (err) {
      console.error(err);
      showSnackbar(
        translateDynamicLabel(err?.message, t) ||
          t("resource.cart.failed_to_action_cart", { action: "update" }),
        "error"
      );
      return false;
    } finally {
      setIsMovingToWishlist(false);
      setIsCartUpdating(false);
      setGlobalCartBusy(false);
    }
  }

  async function handleClearEntireCart() {
    if (!items?.length) {
      return false;
    }
    setIsRemoving(true);
    try {
      return await clearEntireCart({ suppressSuccessSnackbar: false });
    } finally {
      setIsRemoving(false);
    }
  }

  const [isLoyaltyLoading, setIsLoyaltyLoading] = useState(false);

  function onOpenPromoModal() {
    setIsPromoModalOpen(true);
  }
  function onClosePromoModal(e) {
    setIsPromoModalOpen(false);
  }

  function onPriceDetailsClick() {
    const element = document.getElementById("price-breakup-container-id");
    if (element) {
      element.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
    }
  }

  const updateCartCheckoutMode = async (mode) => {
    const checkout_mode =
      mode || (customerCheckoutMode === "other" ? "self" : "other");
    const payload = {
      cartMetaRequestInput: {
        checkout_mode,
      },
      buyNow,
    };
    setCustomerCheckoutMode(checkout_mode);
    await fpi.executeGQL(CART_META_UPDATE, payload);
    fetchCartDetails(fpi, { buyNow });
  };

  const getFulfillmentOptions = async (slug, selectedSize, pincode) => {
    const values = {
      slug,
      size: selectedSize,
      pincode: pincode?.toString() || "",
    };

    const res = await fpi.executeGQL(FULFILLMENT_OPTIONS, values);

    return res?.data?.productsPriceWithFulfillmentOption?.items || [];
  };

  const fetchProductSizes = async (slug) => {
    const res = await fpi.executeGQL(
      GET_PRODUCT_SIZES,
      { slug },
      { skipStoreUpdate: true }
    );
    return res?.data?.product?.sizes?.size_details || [];
  };

  const fetchProductPrice = async (slug, selectedSize, pincode, foSlug) => {
    const payload = {
      slug,
      size: selectedSize,
      pincode: pincode.toString() || "",
      fulfillmentOptionSlug: foSlug || "",
    };

    const res = await fpi.executeGQL(PRODUCT_SIZE_PRICE, payload, {
      skipStoreUpdate: true,
    });

    return res?.data?.productPrice || {};
  };

  const showCartShimmer = isLoading;

  return {
    onApplyLoyaltyPoints,
    isLoyaltyLoading,
    isLoading,
    showCartShimmer,
    isCartUpdating: isCartUpdating || cartQuantityValidationPending,
    isLoggedIn,
    cartData: cart_items,
    checkoutMode,
    cartItems: frozenCartItems ?? cartItemsByItemId,
    cartItemsWithActualIndex: items,
    breakUpValues: breakup_values,
    cartItemCount,
    currencySymbol,
    isAnonymous,
    isValid:
      cart_items?.is_valid &&
      !isCartUpdating && !cartQuantityValidationPending,
    cartQuantityError: exceedsCartQuantity(cart_items)
      ? CART_CHECKOUT_MESSAGE
      : "",
    onValidateCartQuantity: (item, quantity) => {
      if (rejectsQuantityUpdate(cart_items, item?.quantity, quantity)) {
        showSnackbar(CART_QUANTITY_MESSAGE, "error");
        return false;
      }
      return true;
    },
    isNotServicable,
    isOutOfStock,
    isGstInput,
    isPlacingForCustomer,
    isRemoveModalOpen,
    isRemoving,
    isMovingToWishlist,
    isPromoModalOpen,
    buybox,
    applyRewardResponse,
    availableFOCount: appFeatures?.fulfillment_option?.count || 1,
    onUpdateCartItems: updateCartItems,
    onGotoCheckout: gotoCheckout,
    onRemoveIconClick: openRemoveModal,
    onRemoveButtonClick: handleRemoveItem,
    onWishlistButtonClick: handleMoveToWishlist,
    onMoveAllToWishlist: handleMoveAllToWishlist,
    onClearEntireCart: handleClearEntireCart,
    onCloseRemoveModalClick: closeRemoveModal,
    onPriceDetailsClick,
    updateCartCheckoutMode,
    onOpenPromoModal,
    onClosePromoModal,
    customerCheckoutMode,
    getFulfillmentOptions,
    fetchProductPrice,
    fetchProductSizes,
  };
};

export default useCart;
