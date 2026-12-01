import React, {
  useCallback,
  useMemo,
  useState,
  useEffect,
  useRef,
} from "react";
import { GET_QUICK_VIEW_PRODUCT_DETAILS } from "../../queries/plpQuery";
import { FEATURE_PRODUCT_SIZE_PRICE } from "../../queries/featureProductQuery";
import {
  useGlobalStore,
  useGlobalTranslation,
  useNavigate,
} from "fdk-core/utils";
import { LOCALITY } from "../../queries/logisticsQuery";
import { ADD_TO_CART, FULFILLMENT_OPTIONS } from "../../queries/pdpQuery";
import useCart, { fetchCartDetails } from "../cart/useCart";
import {
  useSnackbar,
  useThemeFeature,
  useDeliverPromise,
  useThemeConfig
} from "../../helper/hooks";
import {
  isEmptyOrNull,
  translateDynamicLabel,
  convertUTCDateToLocalDate,
  formatLocale,
  getCartQuantity,
  MAX_CART_QUANTITY,
  CART_QUANTITY_MESSAGE,
  readCurrentCart,
  withCartQuantityLock,
  hasDeliveryLocation,
} from "../../helper/utils";

const useAddToCartModal = ({ fpi, pageConfig }) => {
  const { t } = useGlobalTranslation("translation");
  const { language, countryCode } =
    useGlobalStore(fpi.getters.i18N_DETAILS) || {};
  const locale = language?.locale ? language?.locale : "en";
  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS);
  const pincodeDetails = useGlobalStore(fpi?.getters?.PINCODE_DETAILS);
  const { fulfillment_option } = useGlobalStore(fpi?.getters?.APP_FEATURES);
  const { app_features } = useGlobalStore(fpi.getters.CONFIGURATION) || {};
  const { order = {} } = app_features || {};
  const { isServiceabilityModalOpen = false, selectedAddress } = useGlobalStore(
    fpi?.getters?.CUSTOM_VALUE
  );
  const isOpenPending = useRef(false);
  const [isOpen, setIsOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [productData, setProductData] = useState({
    product: {},
    productPrice: {},
  });
  const [slug, setSlug] = useState("");
  const [selectedSize, setSelectedSize] = useState("");
  const [currentPincode, setCurrentPincode] = useState(
    (pincodeDetails?.localityValue ?? locationDetails?.pincode) || ""
  );
  const [verifiedPincode, setVerifiedPincode] = useState(
    (pincodeDetails?.localityValue ?? locationDetails?.pincode) || ""
  );
  const [pincodeShakeTrigger, setPincodeShakeTrigger] = useState(0);
  const [pincodeErrorMessage, setPincodeErrorMessage] = useState("");
  const [showSizeGuide, setShowSizeGuide] = useState(false);
  const [sizeError, setSizeError] = useState(false);
  const [currentFO, setCurrentFO] = useState({});
  const [fulfillmentOptions, setFulfillmentOptions] = useState([]);

  const navigate = useNavigate();
  const { showSnackbar } = useSnackbar();
  const { getFormattedPromise } = useDeliverPromise({ fpi });
  const { isServiceability, isCrossBorderOrder } = useThemeFeature({ fpi });
  const { onUpdateCartItems, isCartUpdating, cartItems } = useCart(fpi, false);
  const { is_serviceable } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};
  const { globalConfig } = useThemeConfig({ fpi });
  const isMiniCartEnabled =
    globalConfig?.enable_minicart && !globalConfig?.disable_cart;

  const isMto = useMemo(
    () => productData?.product?.custom_order?.is_custom_order || false,
    [productData?.product]
  );

  const fetchProductPrice = useCallback(
    async (size, productSlug) => {
      // Clear error message at the start to prevent showing stale error while loading
      setPincodeErrorMessage("");
      try {
        const productPriceWithFO = await fpi.executeGQL(
          FULFILLMENT_OPTIONS,
          {
            slug: productSlug || slug,
            pincode: currentPincode || "",
            size:
              size ||
              selectedSize ||
              productData?.product?.sizes?.sizes[0]?.value,
          },
          { skipStoreUpdate: false }
        );

        const productPriceList =
          productPriceWithFO?.data?.productsPriceWithFulfillmentOption?.items ||
          [];

        const selectedProductPrice =
          productPriceList.find(
            (foItem) => foItem?.fulfillment_option?.is_default
          ) ||
          productPriceList[0] ||
          {};

        setCurrentFO(selectedProductPrice?.fulfillment_option || {});
        setFulfillmentOptions(productPriceList);

        if (
          isEmptyOrNull(selectedProductPrice) &&
          !hasDeliveryLocation(locationDetails, currentPincode)
        ) {
          // No pincode entered yet. Some channels (e.g. Price Factory) require a
          // pincode and return no items without one; that is not an unserviceable
          // response, so ask for a pincode on checkout instead of erroring here.
          // The add-to-cart buttons treat a falsy value as blocked, so use true.
          setPincodeErrorMessage("");
          fpi.custom.setValue("is_serviceable", true);
        } else if (isEmptyOrNull(selectedProductPrice)) {
          setPincodeErrorMessage(
            productPriceWithFO?.errors?.[0]?.message ||
              t("resource.product.product_not_serviceable")
          );
          fpi.custom.setValue("is_serviceable", false);
        } else {
          setPincodeErrorMessage("");
          fpi.custom.setValue("is_serviceable", true);
        }

        return selectedProductPrice;
      } catch (error) {
        console.error(error);
        // Clear error on catch to prevent showing stale error
        setPincodeErrorMessage("");
      }
    },
    [
      slug,
      currentPincode,
      selectedSize,
      productData?.product,
      fpi,
      t,
      locationDetails,
    ]
  );

  const fetchProductData = useCallback(
    async (productSlug) => {
      try {
        const productDetails = await fpi.executeGQL(
          GET_QUICK_VIEW_PRODUCT_DETAILS,
          { slug: productSlug },
          { skipStoreUpdate: false }
        );

        const isMtoProduct =
          productDetails?.data?.product?.custom_order?.is_custom_order || false;
        const allSizes = productDetails?.data?.product?.sizes?.sizes || [];
        const firstAvailableSize =
          allSizes.find((size) => size.quantity > 0 || isMtoProduct) ||
          allSizes[0];
        if (firstAvailableSize) {
          const productPriceData = await fetchProductPrice(
            firstAvailableSize?.value,
            productDetails?.data?.product?.slug
          );
          setSelectedSize(firstAvailableSize?.value);
          setProductData({
            productPrice: productPriceData || {},
            product: productDetails?.data?.product,
          });
        } else {
          setProductData({
            productPrice: {},
            product: productDetails?.data?.product,
          });
        }
      } catch (error) {
        console.error(error);
      }
    },
    [fetchProductPrice, fpi, pageConfig]
  );

  const handleAddToCart = useCallback(
    async (productSlug) => {
      if (!order?.enabled) {
        console.log("triggered");

        showSnackbar(
          translateDynamicLabel(order?.message, t) ||
            t("resource.common.order_not_accepting"),
          "error"
        );
        return;
      }
      setIsLoading(true);
      setSlug(productSlug);
      // Skip mandatory pincode check when international is enabled and seller country != location country
      if (
        isServiceability &&
        pageConfig?.mandatory_pincode &&
        !selectedAddress &&
        !isCrossBorderOrder
      ) {
        fpi.custom.setValue("isServiceabilityModalOpen", true);
        isOpenPending.current = true;
        await fetchProductData(productSlug);
        setIsLoading(false);
      } else {
        await fetchProductData(productSlug);
        setIsLoading(false);
        setIsOpen(true);
      }
    },
    [fetchProductData, selectedAddress, pageConfig]
  );

  const onSizeSelection = useCallback(
    async (sizeValue) => {
      const size = productData?.product?.sizes?.sizes?.find(
        (size) => size.value === sizeValue
      );
      if (size?.quantity === 0 && !isMto) {
        return;
      }
      setSelectedSize(sizeValue);
      setSizeError(false);

      const productPriceData = await fetchProductPrice(sizeValue);
      setProductData((prevData) => ({
        ...prevData,
        productPrice: productPriceData || {},
      }));
    },
    [isMto, fetchProductPrice]
  );

  const handleClose = useCallback(() => {
    if (!showSizeGuide) {
      setIsOpen(false);
      setIsLoading(false);
      setProductData({ product: {}, productPrice: {} });
      setSelectedSize("");
      setPincodeErrorMessage("");
      setSlug("");
    }
  }, [showSizeGuide]);

  const checkPincode = useCallback(
    async (postCode, productSlug) => {
      try {
        const localityData = await fpi.executeGQL(LOCALITY, {
          locality: `pincode`,
          localityValue: `${postCode}`,
        });

        if (localityData?.data?.locality) {
          const productPriceData = await fetchProductPrice("", productSlug);

          setVerifiedPincode(postCode);
          setProductData((prevData) => ({
            ...prevData,
            productPrice: productPriceData || {},
          }));
        } else {
          setPincodeErrorMessage(
            localityData?.errors?.[0]?.message ||
              t("resource.common.address.pincode_verification_failure")
          );
        }
      } catch (error) {
        console.error(error);
      }
    },
    [fetchProductPrice, fpi]
  );

  const triggerMiniCartOpen = useCallback(() => {
    if (isMiniCartEnabled) {
      fpi?.custom?.setValue("openMiniCartTrigger", Date.now());
    }
  }, [fpi, isMiniCartEnabled]);

  const handleSlugChange = useCallback(
    async (productSlug) => {
      setSlug(productSlug);
      setSelectedSize("");
      await fetchProductData(productSlug, true);
    },
    [fetchProductData, currentPincode, checkPincode]
  );

  const handleViewMore = useCallback(() => {
    navigate(`/product/${productData?.product?.slug}`, {
      state: {
        product: productData?.product,
      },
    });
  }, [navigate, productData]);

  const updatePincode = useCallback((code) => {
    setPincodeErrorMessage("");
    setCurrentPincode(code);
  }, []);

  const handleCloseSizeGuide = useCallback((event) => {
    event?.preventDefault();
    event?.stopPropagation();
    setShowSizeGuide(false);
  }, []);

  const handleShowSizeGuide = useCallback(() => {
    setShowSizeGuide(true);
  }, []);

  const addProductForCheckout = useCallback(
    async (event, size, buyNow = false) => {
      if (event) {
        event.stopPropagation();
      }

      // Skip mandatory pincode check when international is enabled and seller country != location country
      if (!isCrossBorderOrder) {
        // No price items because no location was entered yet: ask for one.
        if (
          !pageConfig?.mandatory_pincode &&
          isEmptyOrNull(productData?.productPrice) &&
          !hasDeliveryLocation(locationDetails, currentPincode)
        ) {
          if (isServiceability) {
            // No pincode input in this mode: pick a location, then reopen.
            fpi.custom.setValue("isServiceabilityModalOpen", true);
            isOpenPending.current = true;
            setIsOpen(false);
          } else {
            setPincodeErrorMessage(t("resource.product.enter_valid_location"));
            setPincodeShakeTrigger((currentTrigger) => currentTrigger + 1);
          }
          showSnackbar(t("resource.product.enter_valid_location"), "error");
          return;
        }
        const draftPincode = currentPincode?.trim?.() || "";
        const hasEnteredPincode = Boolean(draftPincode);
        const hasUnverifiedPincode =
          hasEnteredPincode && draftPincode !== verifiedPincode;
        const hasRequiredEmptyPincode =
          pageConfig?.mandatory_pincode && !draftPincode;

        if (hasUnverifiedPincode || hasRequiredEmptyPincode) {
          setPincodeErrorMessage(t("resource.product.enter_valid_location"));
          if (pageConfig?.mandatory_pincode) {
            setPincodeShakeTrigger((currentTrigger) => currentTrigger + 1);
          }
          return;
        }
        if (
          pageConfig?.mandatory_pincode &&
          (currentPincode?.length !== 6 || pincodeErrorMessage.length)
        ) {
          setPincodeErrorMessage(t("resource.product.enter_valid_location"));
          setPincodeShakeTrigger((currentTrigger) => currentTrigger + 1);
          return;
        }
        if (
          !pageConfig?.mandatory_pincode &&
          ((currentPincode?.length > 0 && currentPincode?.length < 6) ||
            pincodeErrorMessage.length)
        ) {
          setPincodeErrorMessage(t("resource.product.enter_valid_location"));
          return;
        }
        if (
          !pageConfig?.mandatory_pincode &&
          (!currentPincode?.length || currentPincode?.length === 6) &&
          !pincodeErrorMessage.length
        ) {
          setPincodeErrorMessage("");
        }
      }

      if (!size) {
        setSizeError(true);
        return;
      }

      if (productData?.productPrice !== null) {
        let quantity = "";

        const moq = productData?.product?.moq || false;
        const availableQty = selectedSize?.quantity;
        if (moq) {
          quantity =
            availableQty > moq?.increment_unit
              ? moq?.increment_unit
              : (moq?.minimum ?? 1);
        }

        const payload = {
          buyNow,
          areaCode: currentPincode?.toString(),
          addCartRequestInput: {
            items: [
              {
                article_assignment: {
                  level: `${productData?.productPrice?.article_assignment?.level}`,
                  strategy: `${productData?.productPrice?.article_assignment?.strategy}`,
                },
                article_id: productData?.productPrice?.article_id?.toString(),
                item_id: productData?.product?.uid,
                item_size: size?.toString(),
                quantity,
                seller_id: productData?.productPrice?.seller?.uid,
                store_id: productData?.productPrice?.store?.uid,
                fulfillment_option_slug: currentFO?.slug || "",
              },
            ],
          },
        };

        return withCartQuantityLock(fpi, async () => {
          const cart = buyNow ? { items: [] } : await readCurrentCart(fpi);
          if (getCartQuantity(cart) + (Number(quantity) || 1) > MAX_CART_QUANTITY) {
            throw new Error(CART_QUANTITY_MESSAGE);
          }
          return fpi.executeGQL(ADD_TO_CART, payload, { skipCache: true });
        }).then((outRes) => {
          if (!outRes?.data?.AddItemsToCart?.["magic-checkout"]) {
            if (outRes?.data?.addItemsToCart?.success) {
              if (!buyNow) fetchCartDetails(fpi);
              showSnackbar(
                translateDynamicLabel(
                  outRes?.data?.addItemsToCart?.message,
                  t
                ) || t("resource.common.add_to_cart_success"),
                "success"
              );
              if (buyNow) {
                navigate(
                  `/cart/checkout/?buy_now=true&id=${outRes?.data?.addItemsToCart?.cart?.id}`
                );
              }
            } else {
              showSnackbar(
                translateDynamicLabel(
                  outRes?.data?.addItemsToCart?.message,
                  t
                ) || t("resource.common.add_cart_failure"),
                "error"
              );
            }
          }
          triggerMiniCartOpen();
          return outRes;
        }).catch((error) => {
          showSnackbar(error.message || t("resource.common.add_cart_failure"), "error");
        });
      }
    },
    [
      pageConfig,
      currentPincode,
      verifiedPincode,
      pincodeErrorMessage,
      sizeError,
      productData,
      selectedSize,
      fpi,
      fetchCartDetails,
      showSnackbar,
      navigate,
      triggerMiniCartOpen,
      locationDetails,
      isServiceability,
      isCrossBorderOrder,
    ]
  );

  const selectedItemDetails = useMemo(() => {
    let currentItemDetails = {};

    if (selectedSize) {
      const cartItemsKey = Object.keys(cartItems || {});
      const selectedItemKey = `${productData?.product?.uid}_${selectedSize}_${currentFO?.slug}_${productData?.productPrice?.store?.uid}`;

      cartItemsKey.some((item, index) => {
        const itemKeyWithoutItemIndex = item.substring(
          0,
          item.lastIndexOf("_")
        );

        if (itemKeyWithoutItemIndex === selectedItemKey) {
          currentItemDetails = { ...cartItems[item], itemIndex: index };
          return true;
        }

        return false;
      });
    }

    return currentItemDetails;
  }, [selectedSize, cartItems, productData]);

  const selectedSizeDetails = useMemo(() => {
    return productData?.product?.sizes?.sizes?.find(
      ({ value }) => selectedSize === value
    );
  }, [selectedSize]);

  const deliveryPromise = productData?.productPrice?.delivery_promise;

  const tatMessage = useMemo(() => {
    if (!deliveryPromise) return "";
    return getFormattedPromise(deliveryPromise);
  }, [deliveryPromise, countryCode, getFormattedPromise]);

  const moq = productData?.product?.moq;
  const incrementDecrementUnit = moq?.increment_unit ?? 1;
  const minCartQuantity = moq?.minimum || 1;
  const maxCartQuantity = Math.min(
    moq?.maximum || Number.POSITIVE_INFINITY,
    selectedSizeDetails?.quantity || 0
  );

  const cartUpdateHandler = async (event, quantity, operation) => {
    let totalQuantity = (selectedItemDetails?.quantity || 0) + quantity;

    if (operation === "edit_item") {
      totalQuantity = quantity;
    }

    if (!isMto) {
      if (totalQuantity > maxCartQuantity) {
        totalQuantity = maxCartQuantity;
        showSnackbar(
          `${t("resource.product.max_quantity")} ${maxCartQuantity}.`,
          "error"
        );
      }

      if (totalQuantity < minCartQuantity) {
        if (operation === "edit_item") {
          totalQuantity = minCartQuantity;
          showSnackbar(
            `${t("resource.product.min_quantity")} ${minCartQuantity}.`,
            "error"
          );
        } else if (selectedItemDetails?.quantity > minCartQuantity) {
          totalQuantity = minCartQuantity;
        } else {
          totalQuantity = 0;
        }
      }
    }

    if (selectedItemDetails?.quantity !== totalQuantity) {
      onUpdateCartItems(
        event,
        selectedItemDetails,
        selectedSize,
        totalQuantity,
        selectedItemDetails?.itemIndex,
        "update_item"
      );
    }
  };

  useEffect(() => {
    const savedPincode =
      (pincodeDetails?.localityValue ?? locationDetails?.pincode) || "";
    setCurrentPincode(savedPincode);
    setVerifiedPincode(savedPincode);
  }, [pincodeDetails, locationDetails]);

  useEffect(() => {
    if (!isOpen) {
      const savedPincode =
        (pincodeDetails?.localityValue ?? locationDetails?.pincode) || "";
      setCurrentPincode(savedPincode);
      setVerifiedPincode(savedPincode);
    }
  }, [isOpen]);

  useEffect(() => {
    if (fulfillmentOptions?.length && currentFO?.slug) {
      const currentProductPrice = fulfillmentOptions.find(
        (foItem) => foItem?.fulfillment_option?.slug === currentFO?.slug
      );

      setProductData((prevData) => ({
        ...prevData,
        productPrice: currentProductPrice || {},
      }));
    }
  }, [currentFO?.slug]);

  useEffect(() => {
    const handlePlaceSelection = async () => {
      setIsOpen(true);
      const isMtoProduct =
        productData?.product?.custom_order?.is_custom_order || false;
      const allSizes = productData?.product?.sizes?.sizes || [];
      const firstAvailableSize =
        allSizes.find((size) => size.quantity > 0 || isMtoProduct) ||
        allSizes[0];
      if (firstAvailableSize) {
        const productPriceData = await fetchProductPrice(
          firstAvailableSize?.value,
          slug
        );
        setSelectedSize(firstAvailableSize?.value);
        setProductData((prevData) => ({
          ...prevData,
          productPrice: productPriceData || {},
        }));
      }
      isOpenPending.current = false;
    };
    if (
      !isServiceabilityModalOpen &&
      selectedAddress &&
      isOpenPending.current
    ) {
      handlePlaceSelection();
    }
  }, [selectedAddress, isServiceabilityModalOpen]);

  useEffect(() => {
    if (!isServiceabilityModalOpen) {
      isOpenPending.current = false;
    }
  }, [isServiceabilityModalOpen]);

  return {
    isOpen,
    isLoading,
    productData,
    pageConfig,
    slug,
    selectedSize,
    showSizeGuide,
    sizeError,
    deliverInfoProps: useMemo(
      () => ({
        pincode: currentPincode,
        setPincode: setCurrentPincode,
        tatMessage,
        isServiceability,
        pincodeErrorMessage,
        pincodeShakeTrigger,
        setPincodeErrorMessage,
        availableFOCount: fulfillment_option?.count || 1,
        checkPincode,
        isCrossBorderOrder,
      }),
      [
        currentPincode,
        tatMessage,
        pincodeErrorMessage,
        pincodeShakeTrigger,
        fulfillmentOptions,
        checkPincode,
        isCrossBorderOrder,
      ]
    ),
    selectedItemDetails,
    isCartUpdating,
    cartUpdateHandler,
    maxCartQuantity,
    incrementDecrementUnit,
    minCartQuantity,
    handleClose,
    handleAddToCart,
    handleSlugChange,
    onSizeSelection,
    addProductForCheckout,
    handleViewMore,
    handleCloseSizeGuide,
    handleShowSizeGuide,
    fulfillmentOptions,
    currentFO,
    setCurrentFO,
    availableFOCount: fulfillment_option?.count || 1,
    getDeliveryPromise: getFormattedPromise,
    is_serviceable,
  };
};

export default useAddToCartModal;
