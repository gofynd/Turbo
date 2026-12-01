import { useEffect, useState, useMemo, useRef } from "react";
import { productsPriceWithFulfillmentOptionHandler } from "fdk-store/lib/graphql/query/productsPriceWithFulfillmentOption.handler";
import useInternational from "../../../components/header/useInternational";
import {
  ADD_TO_CART,
  CHECK_PINCODE,
  GET_PRODUCT_DETAILS,
  GET_PRODUCT_PROMOTIONS,
  OFFERS,
  PRODUCT_SELLERS,
  FULFILLMENT_OPTIONS,
  PRODUCT_DETAILS_WITH_SIZE,
  BUNDLE_ITEMS,
  BUNDLES_BY_CHILD,
} from "../../../queries/pdpQuery";
import useHeader from "../../../components/header/useHeader";
import {
  ADD_WISHLIST,
  CART_ITEMS_COUNT,
  FOLLOWED_PRODUCTS_IDS,
  REMOVE_WISHLIST,
} from "../../../queries/wishlistQuery";
import {
  useSnackbar,
  usePincodeInput,
  useThemeFeature,
  useThemeConfig,
} from "../../../helper/hooks";
import {
  getLocationContext,
  syncDeliveryLocation,
} from "../../../components/header/location-modal/delivery-location";
import { releaseAutoLocation } from "../../../components/header/location-modal/auto-location-state";
import {
  isEmptyOrNull,
  translateDynamicLabel,
  pickSelectableSize,
  executeAddToCart,
  hasDeliveryLocation,
} from "../../../helper/utils";
import { WISHLIST_PAGE_SIZE } from "../../../helper/constant";
import { fetchCartDetails } from "../../cart/useCart";
import {
  useGlobalStore,
  useNavigate,
  useGlobalTranslation,
} from "fdk-core/utils";

const useProductDescription = ({
  fpi,
  slug,
  size,
  props,
  cachedProductData,
}) => {
  const { t } = useGlobalTranslation("translation");
  const { mandatory_pincode } = props;
  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS);
  const customValues = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};
  const PRODUCT = useGlobalStore(fpi.getters.PRODUCT);
  const LoggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const { isPdpSsrFetched, isI18ModalOpen, ssrProductInfo } = useGlobalStore(
    fpi?.getters?.CUSTOM_VALUE
  );
  const { app_features } = useGlobalStore(fpi.getters.CONFIGURATION) || {};
  const { order = {} } = app_features || {};
  const { buybox, fulfillment_option } = useGlobalStore(
    fpi.getters.APP_FEATURES
  );
  const { bundles: ssrBundles, bundleProducts: ssrBundleProducts } =
    ssrProductInfo || {};

  const { isServiceability, isCrossBorderOrder, isInternational } =
    useThemeFeature({ fpi });
  const { globalConfig } = useThemeConfig({ fpi });
  const isMiniCartEnabled =
    globalConfig?.enable_minicart && !globalConfig?.disable_cart;
  const {
    isLoading: isCountryDetailsLoading,
    i18nDetails,
    isValidDeliveryLocation,
    deliveryLocation,
    isServiceabilityPincodeOnly,
    fetchCountrieDetails,
    countryDetails,
  } = useInternational({
    fpi,
  });
  const pincodeInput = usePincodeInput();
   const { is_serviceable } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) || {};
  const [currentImageIndex, setCurrentImageIndex] = useState(0);
  const [currentSize, setCurrentSize] = useState(
    isPdpSsrFetched ? ssrProductInfo?.size || null : null
  );
  const [followed, setFollowed] = useState(false);
  const [offers, setOffers] = useState({});
  const [allStoresInfo, setAllStoresInfo] = useState({});
  const [selectPincodeError, setSelectPincodeError] = useState(false);
  const [pincodeErrorMessage, setPincodeErrorMessage] = useState("");
  const [isPageLoading, setIsPageLoading] = useState(!isPdpSsrFetched);
  const [bundleProducts, setBundleProducts] = useState(ssrBundleProducts);
  const [bundles, setBundles] = useState(ssrBundles);
  const [isBundlesLoading, setIsBundlesLoading] = useState(false);

  const isProductDataLoading = useMemo(
    () => isPageLoading && isEmptyOrNull(cachedProductData),
    [isPageLoading, cachedProductData]
  );

  const isCurrentProduct = PRODUCT?.product_details?.slug === slug;

  const getProductDetails = () => {
    if (isPageLoading && !isEmptyOrNull(cachedProductData))
      return cachedProductData;
    if (isCurrentProduct) return PRODUCT?.product_details || {};
    return cachedProductData || {};
  };

  const getProductMeta = () => {
    if (isPageLoading && !isEmptyOrNull(cachedProductData))
      return cachedProductData;
    if (isCurrentProduct) return PRODUCT?.product_meta || {};
    return cachedProductData || {};
  };

  const product_details = getProductDetails();
  const product_meta = getProductMeta();

  const { product_price_with_fullfillment } = PRODUCT;

  const foItems = product_price_with_fullfillment?.items || [];

  const selectedFO =
    foItems.find((foItem) => foItem?.fulfillment_option?.is_default) ||
    foItems[0];

  const [currentFO, setCurrentFO] = useState(
    selectedFO?.fulfillment_option || {}
  );
  const [fulfillmentOptions, setFulfillmentOptions] = useState(foItems);

  const [productPriceBySlug, setProductPriceBySlug] = useState(
    selectedFO || {}
  );
  const { wishlistIds } = useHeader(fpi);
  const { showSnackbar } = useSnackbar();
  const navigate = useNavigate();
  const [isLoading, setIsLoading] = useState(false);
  const [isSellerLoading, setIsSellerLoading] = useState(false);
  const [isLoadingPriceBySize, setIsLoadingPriceBySize] = useState(false);
  const locationPincode = locationDetails?.pincode || "";
  // Locality and coordinates are supplied through the SDK location cookie.
  // A city-only address or a new map point can keep the same (or no) pincode.
  const locationKey = JSON.stringify(locationDetails || {});
  const priceContextKey = JSON.stringify([
    slug,
    currentSize?.value,
    locationKey,
    i18nDetails?.countryCode,
    i18nDetails?.currency?.code,
  ]);
  const latestPriceContext = useRef(priceContextKey);
  latestPriceContext.current = priceContextKey;
  const priceRequest = useRef(0);
  const pincodeRequest = useRef(0);
  const [pincodeDraft, setPincodeDraft] = useState(null);
  useEffect(() => {
    setPincodeDraft(null);
  }, [locationPincode, i18nDetails?.countryCode]);
  const [pincodeShakeTrigger, setPincodeShakeTrigger] = useState(0);
  const triggerPincodeShake = () => {
    setPincodeShakeTrigger((currentTrigger) => currentTrigger + 1);
  };
  // const isLoading =
  //   productMetaLoading ||
  //   productDetailsLoading ||
  //   productPriceBySlugLoading ||
  //   false;

  const fetchBundlesByChild = async ({ size }) => {
    setIsBundlesLoading(true);
    try {
      const { data } = await fpi.executeGQL(BUNDLES_BY_CHILD, {
        slug,
        size,
      });
      if (data?.bundlesByChild?.items) {
        setBundles(data.bundlesByChild.items);
      }
    } catch (error) {
      // Error handled silently
    } finally {
      setIsBundlesLoading(false);
    }
  };

  useEffect(() => {
    if (slug && productPriceBySlug?.store?.uid) {
      const values = {
        slug,
        storeIdInt: productPriceBySlug?.store?.uid,
        storeIdString: productPriceBySlug?.store?.uid?.toString(),
      };
      fpi.executeGQL(GET_PRODUCT_PROMOTIONS, values).then((res) => {
        setOffers({
          coupons: res.data?.coupons?.available_coupon_list || [],
          promotions: res.data?.promotions?.available_promotions || [],
        });
      });
    }
  }, [slug, productPriceBySlug?.store?.uid]);

  useEffect(() => {
    if (slug && (!isPdpSsrFetched || slug !== PRODUCT?.product_details?.slug)) {
      let sizeToSelect;
      setIsLoading(true);
      setIsPageLoading(true);
      setCurrentSize(null);
      setPincodeErrorMessage("");

      const values = { slug };
      if (size) {
        values.size = size;
      }
      const query = size ? PRODUCT_DETAILS_WITH_SIZE : GET_PRODUCT_DETAILS;
      fpi
        .executeGQL(query, values)
        .then((res) => {
          const product = res?.data?.product;
          if (
            product == null ||
            (typeof product === "object" && Object.keys(product).length === 0)
          ) {
            fpi.custom.setValue("isProductNotFound", true);
          } else {
            fpi.custom.setValue("isProductNotFound", false);
            fpi.custom.setValue(
              "productPromotions",
              res?.data?.promotions || {}
            );
            const productSizes = product?.sizes?.sizes || [];
            const isMto = product?.custom_order?.is_custom_order || false;
            sizeToSelect = pickSelectableSize({
              sizesList: productSizes,
              urlSizeValue: size,
              isMto,
            });
            if (sizeToSelect?.value) {
              setCurrentSize(sizeToSelect);
              if (sizeToSelect?.is_bundle_item) {
                fetchBundlesByChild({
                  size: sizeToSelect?.value,
                });
              } else {
                // Clear bundles when switching to non-bundle size
                setBundles([]);
              }
            }
            if (
              product.item_type === "virtual_bundle" ||
              product.item_type === "physical_bundle"
            ) {
              fpi
                .executeGQL(BUNDLE_ITEMS, { slug })
                .then(({ data, errors }) => {
                  if (data?.bundleItems?.items) {
                    setBundleProducts(data.bundleItems.items);
                  }
                })
                .catch((err) => {});
            }
          }
        })
        .catch(() => {
          fpi.custom.setValue("isProductNotFound", true);
        })
        .finally(() => {
          setIsLoading(false);
          setIsPageLoading(false);
        });
    }
    return () => {
      setBundles([]);
      setBundleProducts([]);
    };
  }, [slug, i18nDetails?.currency?.code]);

  useEffect(() => {
    const { size, bundles, bundleProducts } = ssrProductInfo || {};
    if (size) {
      setCurrentSize(size);
    }
    setBundles(bundles);
    setBundleProducts(bundleProducts);
  }, []);

  useEffect(() => {
    if (!isEmptyOrNull(product_price_with_fullfillment)) {
      const foItems = product_price_with_fullfillment?.items || [];

      const selectedFO =
        foItems.find((foItem) => foItem?.fulfillment_option?.is_default) ||
        foItems[0];

      setCurrentFO(selectedFO?.fulfillment_option || {});
      setFulfillmentOptions(foItems);

      setProductPriceBySlug(selectedFO || {});
    }
  }, [product_price_with_fullfillment]);

  useEffect(() => {
    if (fulfillmentOptions?.length && currentFO?.slug) {
      const currentProductPrice = fulfillmentOptions.find(
        (foItem) => foItem?.fulfillment_option?.slug === currentFO?.slug
      );

      setProductPriceBySlug(currentProductPrice);
    }
  }, [currentFO?.slug]);

  useEffect(() => {
    setFollowed(wishlistIds?.includes(product_details?.uid));
  }, [LoggedIn, wishlistIds, product_details]);

  const fetchProductPrice = async (pincode = "") => {
    if (!currentSize?.value) return;
    const reqPincode = pincode || locationPincode;
    const request = ++priceRequest.current;
    const isCurrent = () => {
      const state = fpi.store.getState();
      const currentI18n = fpi.getters.i18N_DETAILS(state) || {};
      return (
        request === priceRequest.current &&
        latestPriceContext.current === priceContextKey &&
        JSON.stringify(fpi.getters.LOCATION_DETAILS(state) || {}) ===
          locationKey &&
        currentI18n.countryCode === i18nDetails?.countryCode &&
        currentI18n.currency?.code === i18nDetails?.currency?.code
      );
    };

    // Clear error message at the start to prevent showing stale error while loading
    setPincodeErrorMessage("");
    setIsLoadingPriceBySize(true);
    const payload = {
      slug,
      size: currentSize?.value.toString(),
      pincode: reqPincode.toString() || "",
    };
    const applyPrice = (price) => {
      // Retain the SDK's store updates and product.price events for the accepted
      // response, including analytics/extensions listening to those events.
      productsPriceWithFulfillmentOptionHandler(
        price,
        fpi.store.dispatch,
        payload,
        fpi.store.getState(),
        {}
      );
    };
    try {
      // Apply only the latest result: an earlier address/size request may finish
      // last, and the SDK otherwise writes it to PRODUCT before this callback.
      const res = await fpi.executeGQL(FULFILLMENT_OPTIONS, payload, {
        skipStoreUpdate: true,
      });
      if (!isCurrent()) return;
      const price = res?.data?.productsPriceWithFulfillmentOption;
      if (!price) {
        throw res?.errors?.[0] || new Error(t("resource.common.error_message"));
      }
      applyPrice(price);
      if (
        !price?.items?.length &&
        !hasDeliveryLocation(locationDetails, reqPincode)
      ) {
        // No location entered yet. Some channels (e.g. Price Factory) require a
        // pincode and return no items without one; that is not an unserviceable
        // response, so ask for a location on checkout instead of erroring here.
        setPincodeErrorMessage("");
        fpi.custom.setValue("is_serviceable", undefined);
      } else if (!price?.items?.length) {
        setPincodeErrorMessage(
          res?.errors?.[0]?.message ||
            t("resource.product.product_not_serviceable")
        );
        fpi.custom.setValue("is_serviceable", false);
      } else {
        setSelectPincodeError(false);
        setPincodeErrorMessage("");
        fpi.custom.setValue("is_serviceable", true);
      }
      return res;
    } catch (error) {
      if (!isCurrent()) return;
      // A transport/GraphQL failure is not a confirmed unserviceable response.
      fpi.store.dispatch({
        type: "product/setproductPriceFO",
        payload: { items: [], ...payload },
      });
      setPincodeErrorMessage(
        error?.message || t("resource.common.error_message")
      );
      fpi.custom.setValue("is_serviceable", undefined);
    } finally {
      if (isCurrent()) setIsLoadingPriceBySize(false);
    }
  };

  useEffect(() => {
    const countryCode = i18nDetails?.countryCode;
    if (!countryCode || countryDetails?.iso2 === countryCode) return;
    let active = true;
    fetchCountrieDetails(
      { countryIsoCode: countryCode },
      { skipStoreUpdate: true }
    )
      .then((res) => {
        if (active && res?.data?.country?.iso2 === countryCode) {
          fpi.custom.setValue("countryDetails", res.data.country);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [i18nDetails?.countryCode, countryDetails?.iso2]);

  useEffect(() => {
    if (slug === PRODUCT?.product_details?.slug && currentSize?.value) {
      fetchProductPrice();
    } else {
      setIsLoadingPriceBySize(false);
    }
    return () => {
      priceRequest.current += 1;
    };
  }, [priceContextKey, PRODUCT?.product_details?.slug]);

  function addToWishList(event) {
    if (event) {
      event.stopPropagation();
    }
    if (!LoggedIn) {
      showSnackbar(t("resource.auth.login.please_login_first"));
      navigate("/auth/login");
      return;
    }
    const values = {
      collectionType: "products",
      collectionId: product_details?.uid?.toString(),
    };
    fpi.executeGQL(ADD_WISHLIST, values).then((OutRes) => {
      if (OutRes?.data?.followById?.message) {
        fpi
          .executeGQL(FOLLOWED_PRODUCTS_IDS, { pageSize: WISHLIST_PAGE_SIZE })
          .then((res) => {
            showSnackbar(t("resource.common.wishlist_add_success"), "success");
          });
      }
    });
  }

  function removeFromWishlist(event) {
    if (event) {
      event.stopPropagation();
    }
    const values = {
      collectionType: "products",
      collectionId: product_details?.uid?.toString(),
    };
    fpi.executeGQL(REMOVE_WISHLIST, values).then((OutRes) => {
      if (OutRes?.data?.unfollowById?.message) {
        fpi
          .executeGQL(FOLLOWED_PRODUCTS_IDS, { pageSize: WISHLIST_PAGE_SIZE })
          .then((res) => {
            showSnackbar(
              t("resource.common.wishlist_remove_success"),
              "success"
            );
          });
      }
    });
  }

  const checkPincode = async (postCode) => {
    const request = ++pincodeRequest.current;
    const countryCode = i18nDetails?.countryCode || countryDetails?.iso2;
    const address = {
      area_code: postCode,
      pincode: postCode,
      country_iso_code: countryCode,
      country: countryDetails?.display_name || "",
    };
    const context = getLocationContext(address, countryDetails);
    if (!context) {
      setPincodeErrorMessage(
        t("resource.common.address.pincode_verification_failure")
      );
      return;
    }

    releaseAutoLocation(fpi);
    if (globalConfig?.auto_detect_location) {
      fpi.custom.setValue("autoLocationStatus", "manual");
    }
    try {
      const response = await syncDeliveryLocation(fpi, context, {
        force: true,
        checkPromise: false,
        onLocality: () => {
          // Use the same committed selection for header, PDP and checkout.
          // The coordinator also clears coordinates left by a previous map pin.
          fpi.custom.setValue("selectedAddress", address);
          try {
            if (typeof window !== "undefined") {
              window.localStorage.setItem(
                "selectedAddress",
                JSON.stringify(address)
              );
            }
          } catch (error) {
            // The in-memory selection still works when storage is unavailable.
          }
          setSelectPincodeError(false);
          setPincodeErrorMessage("");
        },
      });
      if (!response) return;
      // A changed location triggers the pricing effect. Rechecking the current
      // pincode must also refresh, even when the SDK publishes identical values.
      if (postCode === locationPincode) {
        return fetchProductPrice(postCode);
      }
      return response;
    } catch (error) {
      if (request !== pincodeRequest.current) return;
      setPincodeErrorMessage(
        error?.message ||
          t("resource.common.address.pincode_verification_failure")
      );
    }
  };

  function getQty() {
    const moq = product_details?.moq || false;

    // const availableQty = currentSize?.quantity;
    if (moq) {
      return moq?.minimum ?? 1;
    }
  }

  const getProductSellers = (
    listingStrategy = "",
    fulfillmentOptionSlug = ""
  ) => {
    setIsSellerLoading(true);

    const values = {
      size: currentSize?.value.toString(),
      slug,
      strategy: listingStrategy,
      pageNo: 1,
      pageSize: 100,
      fulfillmentOptionSlug,
    };

    fpi
      .executeGQL(PRODUCT_SELLERS, values)
      .then((res) => {
        setAllStoresInfo(res.data?.productSellers || {});
      })
      .finally(() => {
        setIsSellerLoading(false);
      });
  };

  function addProductForCheckout(
    event,
    size,
    buyNow = false,
    itemDetails = productPriceBySlug
  ) {
    if (event) {
      event.stopPropagation();
    }
    if (!order?.enabled) {
      showSnackbar(
        translateDynamicLabel(order?.message, t) ||
          t("resource.common.order_not_accepting"),
        "error"
      );

      return;
    }
    if (isLoadingPriceBySize) {
      return;
    }
    if (isLoading) {
      return;
    }
    const draftPincode = pincodeDraft?.trim?.() || "";
    const hasPincodeDraft = pincodeDraft !== null;
    const hasEnteredPincodeDraft = Boolean(draftPincode);
    const hasUnverifiedPincodeDraft =
      hasEnteredPincodeDraft && draftPincode !== locationPincode;
    const hasRequiredEmptyPincodeDraft =
      mandatory_pincode?.value && hasPincodeDraft && !draftPincode;

    if (
      !isCrossBorderOrder &&
      (hasUnverifiedPincodeDraft || hasRequiredEmptyPincodeDraft)
    ) {
      if (isServiceabilityPincodeOnly) {
        setSelectPincodeError(true);
        if (mandatory_pincode?.value) {
          triggerPincodeShake();
        }
      }
      showSnackbar(t("resource.product.enter_valid_location"), "error");
      return;
    }
    // Skip mandatory pincode check when international is enabled and seller country != location country
    if (
      mandatory_pincode?.value &&
      !isValidDeliveryLocation &&
      !isCrossBorderOrder
    ) {
      if (isServiceabilityPincodeOnly) {
        setSelectPincodeError(true);
        setPincodeErrorMessage("");
        triggerPincodeShake();
      } else if (isServiceability) {
        fpi.custom.setValue("isServiceabilityModalOpen", true);
      } else {
        fpi.custom.setValue("isI18ModalOpen", true);
      }
      showSnackbar(t("resource.product.enter_valid_location"), "error");
      return;
    }
    if (!size) {
      showSnackbar(t("resource.product.select_size_first"), "error");
      return;
    }
    // No price items because no location was entered yet: ask for one.
    if (
      isEmptyOrNull(itemDetails) &&
      !hasDeliveryLocation(locationDetails, locationPincode) &&
      !isCrossBorderOrder
    ) {
      if (isServiceabilityPincodeOnly) {
        setSelectPincodeError(true);
        setPincodeErrorMessage("");
        triggerPincodeShake();
      } else if (isServiceability) {
        fpi.custom.setValue("isServiceabilityModalOpen", true);
      } else {
        fpi.custom.setValue("isI18ModalOpen", true);
      }
      showSnackbar(t("resource.product.enter_valid_location"), "error");
      return;
    }
    if (isEmptyOrNull(itemDetails)) {
      showSnackbar(
        pincodeErrorMessage || t("resource.product.product_not_serviceable"),
        "error"
      );
      return;
    }
    if (itemDetails !== null) {
      const payload = {
        buyNow,
        areaCode: locationPincode.toString(),
        addCartRequestInput: {
          items: [
            {
              article_assignment: {
                level: `${itemDetails?.article_assignment?.level}`,
                strategy: `${itemDetails?.article_assignment?.strategy}`,
              },
              article_id: itemDetails?.article_id?.toString(),
              item_id: product_details?.uid,
              item_size: size?.toString(),
              quantity: getQty(),
              seller_id: itemDetails?.seller?.uid,
              store_id: itemDetails?.store?.uid,
              fulfillment_option_slug: currentFO?.slug || "",
            },
          ],
        },
      };
      setIsLoading(true);
      return executeAddToCart(fpi, ADD_TO_CART, payload).then(async (outRes) => {
        if (!outRes?.data?.AddItemsToCart?.["magic-checkout"]) {
          if (outRes?.data?.addItemsToCart?.success) {
            // fpi.executeGQL(CART_ITEMS_COUNT, null).then((res) => {
            if (!buyNow) {
              await fetchCartDetails(fpi);
               if (isMiniCartEnabled) {
                fpi?.custom?.setValue("openMiniCartTrigger", Date.now());
              }
            }
            showSnackbar(
              translateDynamicLabel(outRes?.data?.addItemsToCart?.message, t) ||
                t("resource.common.add_to_cart_success"),
              "success"
            );
            if (buyNow) {
              navigate(
                `/cart/checkout/?buy_now=true&id=${outRes?.data?.addItemsToCart?.cart?.id}`
              );
            }
            // });
          } else {
            const errorMessage =
              translateDynamicLabel(outRes?.errors?.[0]?.message, t) ||
              translateDynamicLabel(outRes?.data?.addItemsToCart?.message, t) ||
              t("resource.common.add_cart_failure");
            showSnackbar(errorMessage, "error");
          }
        }
        return outRes;
      }).finally(() => {
        setIsLoading(false);
      });
    }
  }

  const moq = product_details?.moq;
  const incrementDecrementUnit = moq?.increment_unit ?? 1;
  const maxCartQuantity = Math.min(
    moq?.maximum || Number.POSITIVE_INFINITY,
    currentSize?.quantity || 0
  );
  const minCartQuantity = moq?.minimum || 1;

  return {
    isProductDataLoading,
    isCurrentProduct,
    productDetails: product_details || {},
    productMeta: product_meta?.sizes || {},
    productPriceBySlug,
    setProductPriceBySlug,
    currentImageIndex,
    currentSize,
    pincode: locationPincode,
    coupons: offers?.coupons || [],
    promotions: offers?.promotions || [],
    isLoading,
    isPageLoading,
    isLoadingPriceBySize,
    followed,
    selectPincodeError,
    pincodeShakeTrigger,
    triggerPincodeShake,
    pincodeErrorMessage,
    buybox,
    pincodeInput,
    isCountryDetailsLoading,
    isValidDeliveryLocation,
    deliveryLocation: deliveryLocation.join(", "),
    isServiceabilityPincodeOnly,
    setCurrentSize,
    setCurrentImageIndex,
    addToWishList,
    removeFromWishlist,
    addProductForCheckout,
    checkPincode,
    setPincodeDraft,
    setPincodeErrorMessage,
    isI18ModalOpen,
    incrementDecrementUnit,
    maxCartQuantity,
    minCartQuantity,
    allStoresInfo,
    getProductSellers,
    isSellerLoading,
    currentFO,
    setCurrentFO,
    fulfillmentOptions,
    setFulfillmentOptions,
    availableFOCount: fulfillment_option?.count || 1,
    bundleProducts,
    isBundlesLoading,
    bundles,
    setBundles,
    fetchBundlesByChild,
    is_serviceable,
  };
};

export default useProductDescription;
