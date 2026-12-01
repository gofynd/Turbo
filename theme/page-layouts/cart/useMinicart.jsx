import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { createPortal } from "react-dom";
import { useGlobalStore, useNavigate } from "fdk-core/utils";
import useCart from "./useCart";
import useCartGst from "./useCartGst";
import useCartCoupon from "./useCartCoupon";
import useCartDeliveryLocation from "./useCartDeliveryLocation";
import Minicart from "../../components/cart/minicart";

let activeMiniCartRendererId = null;

const useMinicart = (fpi, isActive = true, globalConfig = {}) => {
  const navigate = useNavigate();
  const [isMiniCartOpen, setIsMiniCartOpen] = useState(false);
  const customValues = useGlobalStore(fpi.getters.CUSTOM_VALUE) || {};
  const { app_features: appFeatures = {} } =
    useGlobalStore(fpi.getters.CONFIGURATION) || {};
  const { order = {} } = appFeatures;
  const lastMiniCartTrigger = useRef(null);
  const cartState = useCart(fpi, isActive && isMiniCartOpen, {
    onCartUpdated: async ({ cartId, buyNow, operation }) => {
      fpi.custom.setValue("checkoutMiniCartCartUpdatedAt", {
        timestamp: Date.now(),
        cartId,
        buyNow,
        operation,
      });
    },
  });
  const cartGst = useCartGst({ fpi, cartData: cartState.cartData });
  const cartCoupon = useCartCoupon({ fpi, cartData: cartState.cartData });
  const cartDeliveryLocation = useCartDeliveryLocation({
    fpi,
    isDeliveryModalHost: true,
    continueAddressFlowAfterLocation: true,
  });
  const miniCartPropsRef = useRef(null);
  const rendererIdRef = useRef(Symbol("MiniCartRenderer"));
  const MiniCartRenderer = useMemo(
    () =>
      function MiniCartRenderer() {
        const [isPrimaryRenderer, setIsPrimaryRenderer] = useState(() => {
          if (activeMiniCartRendererId === null) {
            activeMiniCartRendererId = rendererIdRef.current;
            return true;
          }
          return activeMiniCartRendererId === rendererIdRef.current;
        });

        useEffect(() => {
          if (activeMiniCartRendererId === null) {
            activeMiniCartRendererId = rendererIdRef.current;
            setIsPrimaryRenderer(true);
          }

          return () => {
            if (activeMiniCartRendererId === rendererIdRef.current) {
              activeMiniCartRendererId = null;
            }
          };
        }, []);

        const props = miniCartPropsRef.current;
        if (!isPrimaryRenderer || !props?.isOpen) return null;
        if (typeof document === "undefined") return null;

        return createPortal(
          <React.Suspense fallback={<div />}>
            <Minicart {...props} />
          </React.Suspense>,
          document.body
        );
      },
    []
  );

  const miniCartItems = useMemo(
    () => cartState.cartItemsWithActualIndex || cartState.cartData?.items || [],
    [cartState.cartItemsWithActualIndex, cartState.cartData?.items]
  );

  const breakupValues = useMemo(
    () => cartState.breakUpValues?.display || [],
    [cartState.breakUpValues?.display]
  );

  const getBreakupValue = useCallback(
    (key) => breakupValues.find(({ key: breakupKey }) => breakupKey === key),
    [breakupValues]
  );

  const totalPrice = useMemo(
    () =>
      getBreakupValue("total")?.value ?? cartState.breakUpValues?.total ?? null,
    [getBreakupValue, cartState.breakUpValues?.total]
  );

  const subTotal = useMemo(
    () =>
      getBreakupValue("subtotal")?.value ??
      getBreakupValue("sub_total")?.value ??
      cartState.breakUpValues?.subtotal ??
      null,
    [
      getBreakupValue,
      cartState.breakUpValues?.subtotal,
      cartState.breakUpValues,
    ]
  );

  const openMiniCart = useCallback(() => {
    if (!isActive) return;
    setIsMiniCartOpen(true);
  }, [isActive]);
  const closeMiniCart = useCallback(() => {
    if (!isActive) return;
    cartCoupon?.onClearCouponError?.();
    setIsMiniCartOpen(false);
  }, [cartCoupon?.onClearCouponError, isActive]);
  const toggleMiniCart = useCallback(() => {
    if (!isActive) return;
    setIsMiniCartOpen((prev) => !prev);
  }, [isActive]);

  useEffect(() => {
    if (!isActive) return;
    if (
      customValues?.openMiniCartTrigger &&
      customValues?.openMiniCartTrigger !== lastMiniCartTrigger.current
    ) {
      lastMiniCartTrigger.current = customValues.openMiniCartTrigger;
      openMiniCart();
    }
  }, [customValues?.openMiniCartTrigger, isActive, openMiniCart]);

  const onViewCart = useCallback(() => {
    if (!isActive) return;
    closeMiniCart();
    navigate("/cart/bag");
  }, [isActive, closeMiniCart, navigate]);

  const onCheckout = useCallback(() => {
    if (!isActive) return;
    closeMiniCart();
    cartState.onGotoCheckout();
  }, [isActive, closeMiniCart, cartState.onGotoCheckout]);

  const onLogin = useCallback(() => {
    if (!isActive) return;
    closeMiniCart();
    navigate("/auth/login?redirectUrl=/cart/bag");
  }, [closeMiniCart, isActive, navigate]);

  const miniCartProps = useMemo(
    () =>
      isActive
        ? {
            isOpen: isMiniCartOpen,
            onClose: closeMiniCart,
            onCheckout,
            onLogin,
            onViewCart,
            deliveryLocationProps: cartDeliveryLocation,
            isLoggedIn: cartState.isLoggedIn,
            isAnonymous: cartState.isAnonymous,
            acceptOrder: order?.enabled,
            miniCartItems,
            miniCartSummary: {
              totalPrice,
              subTotal,
            },
            miniCartBreakupValues: breakupValues,
            currencySymbol: cartState.currencySymbol,
            globalConfig,
            isCartUpdating: cartState.isCartUpdating,
            onUpdateCartItems: cartState.onUpdateCartItems,
            onMoveAllToWishlist: cartState.onMoveAllToWishlist,
            onClearEntireCart: cartState.onClearEntireCart,
            fetchProductSizes: cartState.fetchProductSizes,
            cartItemCount: cartState.cartItemCount,
            isValid: cartState.isValid,
            isNotServicable: cartState.isNotServicable,
            isOutOfStock: cartState.isOutOfStock,
            isLoading: cartState.isLoading,
            availableCouponList: cartCoupon?.availableCouponList || [],
            onApplyCoupon: cartCoupon?.onApplyCouponClick,
            couponError: cartCoupon?.error,
            appliedCoupon: cartCoupon?.successCoupon,
            title: cartCoupon?.title,
            subtitle: cartCoupon?.subtitle,
            couponId: cartCoupon?.couponId,
            couponCode: cartCoupon?.couponCode,
            couponValue: cartCoupon?.couponValue,
            hasCancel: cartCoupon?.hasCancel,
            isCouponListModalOpen: cartCoupon?.isCouponListModalOpen,
            onCouponBoxClick: cartCoupon?.onCouponBoxClick,
            onCouponListCloseModalClick:
              cartCoupon?.onCouponListCloseModalClick,
            couponSuccessGif: cartCoupon?.couponSuccessGif,
            isCouponSuccessModalOpen: cartCoupon?.isCouponSuccessModalOpen,
            onCouponSuccessCloseModalClick:
              cartCoupon?.onCouponSuccessCloseModalClick,
            onRemoveCouponClick: cartCoupon?.onRemoveCouponClick,
            successCoupon: cartCoupon?.successCoupon,
            gstDetails: cartGst,
            buybox: cartState.buybox,
            isGstInput: cartState.isGstInput,
            showCartDiscountPreview:
              globalConfig?.show_cart_discount_preview !== false,
          }
        : null,
    [
      isActive,
      isMiniCartOpen,
      closeMiniCart,
      cartState.onGotoCheckout,
      onLogin,
      onViewCart,
      cartDeliveryLocation,
      cartState.isLoggedIn,
      cartState.isAnonymous,
      order?.enabled,
      miniCartItems,
      totalPrice,
      subTotal,
      breakupValues,
      cartState.currencySymbol,
      globalConfig,
      cartState.isCartUpdating,
      cartState.onUpdateCartItems,
      cartState.onMoveAllToWishlist,
      cartState.onClearEntireCart,
      cartState.fetchProductSizes,
      cartState.cartItemCount,
      cartState.isValid,
      cartState.isNotServicable,
      cartState.isOutOfStock,
      cartState.isLoading,
      cartState.buybox,
      cartCoupon?.availableCouponList,
      cartCoupon?.onApplyCouponClick,
      cartCoupon?.error,
      cartCoupon?.successCoupon,
      cartCoupon?.title,
      cartCoupon?.subtitle,
      cartCoupon?.couponId,
      cartCoupon?.couponCode,
      cartCoupon?.couponValue,
      cartCoupon?.hasCancel,
      cartCoupon?.isCouponListModalOpen,
      cartCoupon?.onCouponBoxClick,
      cartCoupon?.onCouponListCloseModalClick,
      cartCoupon?.couponSuccessGif,
      cartCoupon?.isCouponSuccessModalOpen,
      cartCoupon?.onCouponSuccessCloseModalClick,
      cartCoupon?.onRemoveCouponClick,
      cartCoupon?.onClearCouponError,
      cartGst,
      cartState.isGstInput,
      globalConfig?.show_cart_discount_preview,
    ]
  );

  miniCartPropsRef.current = miniCartProps;

  return {
    ...cartState,
    miniCartItems,
    miniCartBreakupValues: breakupValues,
    miniCartSummary: {
      totalPrice,
      subTotal,
    },
    gstDetails: cartGst,
    isMiniCartOpen,
    openMiniCart,
    closeMiniCart,
    toggleMiniCart,
    onViewCart,
    cartCoupon,
    miniCartProps,
    MiniCartRenderer,
  };
};

export default useMinicart;
