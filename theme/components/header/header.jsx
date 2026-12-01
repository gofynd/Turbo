import { useLocation, useSearchParams } from "react-router-dom";
import React, {
  useEffect,
  useLayoutEffect,
  useState,
  useMemo,
  useRef,
  Suspense,
} from "react";
import { FDKLink } from "fdk-core/components";
import {
  useGlobalStore,
  useNavigate,
  useLocale,
  useGlobalTranslation,
} from "fdk-core/utils";
import { CART_COUNT } from "../../queries/headerQuery";
import {
  isRunningOnClient,
  isEmptyOrNull,
  isLocalePresent,
  getDefaultLocale,
} from "../../helper/utils";
import Search from "./search";
import HeaderDesktop from "./desktop-header";
import Navigation from "./navigation";
import useHeader from "./useHeader";
import styles from "./styles/header.less";
import fallbackLogo from "../../assets/images/logo-header.png";
import { useAccounts } from "../../helper/hooks";
import useHyperlocal from "./location-modal/useHyperlocal";
import { getLocationContext } from "./location-modal/delivery-location";
import { readDeliveryAddress } from "../../helper/delivery-address-selection";
import { useAutoDetectLocation } from "./location-modal/useAutoDetectLocation";
import CartIcon from "../../assets/images/single-row-cart.svg";
import AngleDownIcon from "../../assets/images/header-angle-down.svg";
import BackArrow from "../../assets/images/back.svg";
import { LANGUAGES } from "../../queries/languageQuery";
import I18Dropdown from "./i18n-dropdown";
import Shimmer from "../shimmer/shimmer";
import TruckIcon from "../../assets/images/truck.svg";
import useMinicart from "../../page-layouts/cart/useMinicart";

const LocationModal = React.lazy(
  () => import("./location-modal/location-modal")
);

const TRANSPARENT_SECTION_NAMES = new Set([
  "application-banner",
  "image-slideshow",
  "hero-image",
  "image-gallery",
  "hero-video",
]);

function Header({ fpi }) {
  const { t } = useGlobalTranslation("translation");
  const headerRef = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const [searchParams] = useSearchParams();
  const CART_ITEMS = useGlobalStore(fpi?.getters?.CART);
  const {
    headerHeight = 0,
    currentStep = null,
    openHeaderSearch,
  } = useGlobalStore(fpi.getters.CUSTOM_VALUE);

  const {
    globalConfig,
    cartItemCount,
    appInfo,
    HeaderNavigation = [],
    wishlistCount,
    loggedIn,
  } = useHeader(fpi);

  // Destructure values used from globalConfig (with safe defaults)
  const {
    sticky_header = true,
    sticky_mobile_header_search = false,
    transparent_header = false,
    header_border = false,
    header_layout = "layout_1",
    logo_menu_alignment = "layout_1",
    show_secondary_header_on_checkout = false,
    mobile_logo_max_height_header = 38,
    disable_cart = false,
    button_options = "all",
    show_quantity_control = false,
    show_mobile_icons = false,
    show_mobile_back_button = false,
  } = globalConfig || {};

  const isMiniCartEnabled = globalConfig?.enable_minicart;
  const { MiniCartRenderer, openMiniCart } = useMinicart(
    fpi,
    isMiniCartEnabled,
    globalConfig
  );

  const { openLogin } = useAccounts({ fpi });
  const shouldHide = location.pathname.startsWith("/payment/link/");
  const hideNavList =
    location.pathname.startsWith("/cart/") && show_secondary_header_on_checkout;
  const isStickyMobileSearchPage =
    /^\/(?:products\/?|collections(?:\/.*)?|collection\/[^/]+\/?|brands(?:\/.*)?|categories(?:\/.*)?)?$/.test(
      location.pathname
    );
  const enableStickyMobileSearch =
    sticky_mobile_header_search && !hideNavList && isStickyMobileSearchPage;
  const { activeLocale } = useLocale();
  const i18N_DETAILS = useGlobalStore(fpi.getters.i18N_DETAILS);
  const { supportedLanguages } = useGlobalStore(fpi.getters.CUSTOM_VALUE) || {};
  const [languageIscCode, setLanguageIscCode] = useState([]);
  const [scrolled, setScrolled] = useState(false);
  const [isMobileSearchVisible, setIsMobileSearchVisible] = useState(true);
  const mobileSearchOpenedFromFooter = useRef(false);
  const mobileSearchRef = useRef(null);
  const mobileSearchHeight = useRef(0);

  useEffect(() => {
    if (!enableStickyMobileSearch) return;
    mobileSearchOpenedFromFooter.current = false;
    const updateSearchVisibility = () => {
      // Opening the keyboard or resizing the header can emit scroll events.
      // Keep a footer-opened search visible until the user scrolls the page.
      if (!mobileSearchOpenedFromFooter.current) {
        const searchHeight =
          mobileSearchRef.current?.getBoundingClientRect().height;
        if (searchHeight > 0)
          mobileSearchHeight.current = Math.ceil(searchHeight);
        const scrollY = Math.max(0, window.scrollY);
        setIsMobileSearchVisible(
          (visible) =>
            scrollY <= (visible ? mobileSearchHeight.current + 10 : 10)
        );
      }
    };
    const handlePageScrollGesture = (event) => {
      if (event.target?.closest?.("[data-mobile-header-search]")) return;
      mobileSearchOpenedFromFooter.current = false;
    };
    updateSearchVisibility();
    window.addEventListener("scroll", updateSearchVisibility, {
      passive: true,
    });
    window.addEventListener("touchmove", handlePageScrollGesture, {
      passive: true,
    });
    window.addEventListener("wheel", handlePageScrollGesture, {
      passive: true,
    });
    return () => {
      window.removeEventListener("scroll", updateSearchVisibility);
      window.removeEventListener("touchmove", handlePageScrollGesture);
      window.removeEventListener("wheel", handlePageScrollGesture);
    };
  }, [enableStickyMobileSearch, location.pathname]);

  useEffect(() => {
    if (enableStickyMobileSearch && openHeaderSearch) {
      mobileSearchOpenedFromFooter.current = true;
      setIsMobileSearchVisible(true);
    }
  }, [enableStickyMobileSearch, openHeaderSearch]);
  const [enableTransition, setEnableTransition] = useState(false);
  const isHeaderHiddenForShipmentReattempt =
    /^\/reattempt\/shipment\/[^/]+$/.test(location.pathname);
  const buyNow = searchParams?.get("buy_now") || false;

  const isListingPage = useMemo(() => {
    const regex = /^\/(products\/?|collection\/.+)$/;
    return regex.test(location?.pathname);
  }, [location?.pathname]);

  const isHeaderHidden = useMemo(() => {
    const refundRegex = /^\/refund\/order\/([^/]+)\/shipment\/([^/]+)$/;
    const reattemptShipmentRegex = /^\/reattempt\/shipment\/[^/]+$/;

    return (
      refundRegex.test(location?.pathname) ||
      reattemptShipmentRegex.test(location?.pathname)
    );
  }, [location?.pathname]);

  const sections = useGlobalStore(fpi.getters.PAGE)?.sections;
  const sectionsReady = Array.isArray(sections) && sections.length > 0;

  const isHomePage = location.pathname === "/";
  const normalizedPath = location.pathname.replace(/\/+$/, "") || "/";
  const isMobileHomePage =
    normalizedPath === "/" ||
    (isLocalePresent(activeLocale, supportedLanguages?.items || []) &&
      normalizedPath === `/${activeLocale}`);
  const showMobileBackButton =
    show_mobile_back_button && show_mobile_icons && !isMobileHomePage;

  const handleMobileBack = () => {
    // Checkout steps share a URL and must not depend on browser history.
    if (normalizedPath.endsWith("/cart/checkout")) {
      if (currentStep > 0) {
        fpi.custom.setValue("currentStep", currentStep - 1);
      } else if (currentStep === 0) {
        fpi.custom.setValue("currentStep", null);
        navigate("/cart/bag");
      }
      return;
    }

    // Include browser history from before entering the storefront, too.
    if (isRunningOnClient() && window.history.length > 1) {
      window.history.back();
    } else {
      navigate("/");
    }
  };

  const isValidSection = useMemo(() => {
    if (!sectionsReady) return false;
    return TRANSPARENT_SECTION_NAMES.has(sections[0]?.name);
  }, [sectionsReady, sections]);

  const shouldBeTransparent = useMemo(() => {
    if (!transparent_header) return false;
    if (!isHomePage) return false;
    if (!sectionsReady) return false;
    return isValidSection;
  }, [transparent_header, isHomePage, sectionsReady, isValidSection]);

  useEffect(() => {
    const handleScroll = () => setScrolled(window.scrollY > 10);

    if (sticky_header && shouldBeTransparent) {
      handleScroll();
      const scrollSyncId = window.setTimeout(handleScroll, 0);
      window.addEventListener("scroll", handleScroll);

      return () => {
        window.clearTimeout(scrollSyncId);
        window.removeEventListener("scroll", handleScroll);
      };
    }

    setScrolled(false);

    return () => window.removeEventListener("scroll", handleScroll);
  }, [sticky_header, shouldBeTransparent]);

  useEffect(() => {
    if (supportedLanguages?.items?.length > 0) {
      setLanguageIscCode(supportedLanguages?.items);
    } else {
      setLanguageIscCode([]);
    }

    const i18n = i18N_DETAILS;
    if (!i18n?.language?.locale) {
      fpi.setI18nDetails({
        ...i18n,
        language: {
          ...i18n.language,
          locale: "en",
        },
      });
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const LOCALE_SYNC_FLAG = "localeSyncedTo";

  useEffect(() => {
    if (!isRunningOnClient()) return;
    if (!supportedLanguages?.items?.length || !i18N_DETAILS) return;

    const currentLocale = i18N_DETAILS.language?.locale;
    const validLocale = isLocalePresent(activeLocale, supportedLanguages.items)
      ? activeLocale
      : getDefaultLocale(supportedLanguages.items);

    if (!validLocale || currentLocale === validLocale) return;

    const alreadySyncedTo = sessionStorage.getItem(LOCALE_SYNC_FLAG);
    if (alreadySyncedTo === validLocale) return;

    fpi.setI18nDetails({
      ...i18N_DETAILS,
      language: {
        ...i18N_DETAILS.language,
        locale: validLocale,
      },
    });

    sessionStorage.setItem(LOCALE_SYNC_FLAG, validLocale);

    // NOTE: Commented out — caused double page load on every fresh visit.
    // fpi.setI18nDetails above updates Redux reactively; full reload not needed.
    // window.location.replace(window.location.href);
  }, [activeLocale]); // <-- only when the selected locale changes

  useEffect(() => {
    // Prevent race condition: Only call CART_COUNT if cart items array doesn't exist.
    // If items array exists, CART_DETAILS was already called and will update Redux with full data.
    const hasCartItemsArray = Array.isArray(CART_ITEMS?.cart_items?.items);
    const isCartPage =
      location.pathname === "/cart/bag/" || location.pathname === "/cart/bag";
    // Only fetch cart count if:
    // 1. Cart data is empty/null
    // 2. Items array doesn't exist (CART_DETAILS hasn't been called)
    // 3. Not on cart page (cart page calls CART_DETAILS which includes count)
    // 4. Quantity control is not enabled
    if (
      isEmptyOrNull(CART_ITEMS?.cart_items) &&
      !hasCartItemsArray &&
      !isCartPage &&
      !show_quantity_control
    ) {
      const payload = {
        includeAllItems: true,
        includeCodCharges: true,
        includeBreakup: true,
        buyNow: buyNow === "true",
      };

      // CART_COUNT only returns user_cart_items_count (no items array).
      // This prevents race condition where CART_COUNT response overwrites
      // CART_DETAILS response (which contains full cart data including items).
      // If CART_DETAILS finishes after CART_COUNT, it will overwrite with complete data.
      fpi.executeGQL(CART_COUNT, payload).catch(() => {
        // Silently handle errors - cart count is not critical for header display
        // and errors are already handled by the FPI layer
      });
    }

    const observers = [];

    if (isRunningOnClient()) {
      const header = document?.querySelector(".fdk-theme-header");
      if (header) {
        const resizeObserver = new ResizeObserver(() => {
          fpi.custom.setValue(
            `headerHeight`,
            header.getBoundingClientRect().height
          );
        });
        resizeObserver.observe(header);
        observers.push(resizeObserver);
      }

      if (headerRef.current) {
        const themeHeaderObserver = new ResizeObserver(() => {
          fpi.custom.setValue(
            `themeHeaderHeight`,
            headerRef.current.getBoundingClientRect().height
          );
        });
        themeHeaderObserver.observe(headerRef.current);
        observers.push(themeHeaderObserver);
      }
    }

    return () => {
      observers.forEach((observer) => observer.disconnect());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    if (!isRunningOnClient()) return;
    const header = document?.querySelector(".fdk-theme-header");
    if (!header) return;

    header.dataset.stickyMobileSearch = String(
      enableStickyMobileSearch && !isHeaderHidden
    );

    if (shouldBeTransparent && sticky_header) {
      header.style.position = "fixed";
      header.style.width = "100%";
    } else if (sticky_header) {
      header.style.position = "sticky";
    } else {
      header.style.position = "unset";
    }
    return () => {
      delete header.dataset.stickyMobileSearch;
    };
  }, [
    sticky_header,
    shouldBeTransparent,
    enableStickyMobileSearch,
    isHeaderHidden,
  ]);

  useEffect(() => {
    setEnableTransition(true);
  }, []);

  useEffect(() => {
    if (isRunningOnClient()) {
      setTimeout(() => {}, 1000);
      const cssVariables = {
        "--headerHeight": `${headerHeight}px`,
      };

      const styleElement = document.createElement("style");
      const variables = JSON.stringify(cssVariables)
        .replaceAll(",", ";")
        .replace(/"/g, "");
      const str = `:root, ::before, ::after${variables}`;
      styleElement.innerHTML = str;

      document.head.appendChild(styleElement);

      return () => {
        document.head.removeChild(styleElement);
      };
    }
  }, [headerHeight]);

  const getShopLogoMobile = () => {
    const url = appInfo?.mobile_logo?.secure_url || appInfo?.logo?.secure_url;
    if (!url) return fallbackLogo;
    return /\.(svg|gif)(\?|$)/i.test(url)
      ? url
      : url.replace("original", "resize-h:165");
  };

  const checkLogin = (type) => {
    if (type === "cart") {
      navigate?.("/cart/bag/");
      return;
    }

    if (!loggedIn) {
      openLogin();
      return;
    }

    const routes = {
      profile: "/profile/details",
      profile_mobile: "/profile/profile-tabs",
      wishlist: "/wishlist",
    };

    if (routes[type]) {
      navigate?.(routes[type]);
    }
  };

  const {
    isHeaderServiceability,
    isServiceabilityMandatory,
    deliveryPromise,
    isLoading,
    isServiceabilityModalOpen,
    selectedAddress,
    countryDetails,
    deliveryAddress,
    openServiceabilityModal,
    closeServiceabilityModal,
    dismissServiceabilityModal,
    handleLocationUpdate,
    updatedSelectedAddress,
  } = useHyperlocal(fpi, "header");
  const { isDetecting } = useAutoDetectLocation({
    fpi,
    globalConfig,
    isLoading,
    updatedSelectedAddress,
  });
  const openHeaderLocation = () =>
    openServiceabilityModal({ source: "header" });

  const query = new URLSearchParams(useLocation().search);
  const checkoutId = query.get("id");

  // CRITICAL: Close modal immediately when navigating to checkout page
  // This ensures modal is closed even if it was open from another page
  useEffect(() => {
    const isCheckoutPage = location.pathname.includes("/cart/checkout");
    if (isCheckoutPage && isServiceabilityModalOpen) {
      closeServiceabilityModal({ forCheckout: true });
    }
  }, [location.pathname, isServiceabilityModalOpen, closeServiceabilityModal]);

  useEffect(() => {
    // Wait for address loading to complete before checking
    if (isLoading || isDetecting) {
      return;
    }

    // After logout: do not auto-open "Deliver to" modal until user is on home page
    const postLogout =
      isRunningOnClient() && sessionStorage.getItem("fdk_post_logout");
    const isHomePage =
      location.pathname === "/" ||
      (location.pathname.startsWith("/") &&
        location.pathname.slice(1).split("/").length === 1);
    if (postLogout) {
      if (isHomePage) {
        sessionStorage.removeItem("fdk_post_logout");
      } else {
        return;
      }
    }

    // Don't open address modal on:
    // 1. Order-status/order-tracking pages
    // 2. Checkout page (checkout page has its own address selection flow) - ALWAYS skip
    // 3. Cart page (cart page has its own address selection UI)
    const isOrderStatusPage =
      location.pathname.includes("/order-status") ||
      location.pathname.includes("/order-tracking");
    const isCheckoutPage = location.pathname.includes("/cart/checkout");
    const isCartPage =
      location.pathname === "/cart/bag" || location.pathname === "/cart/bag/";

    // CRITICAL: NEVER open modal on checkout page - checkout has its own address flow
    if (isCheckoutPage) {
      // Also close modal if it's already open (shouldn't happen, but safety check)
      if (isServiceabilityModalOpen) {
        closeServiceabilityModal({ forCheckout: true });
      }
      return;
    }

    // Don't open modal on order-status or cart pages
    if (isOrderStatusPage || isCartPage) {
      return;
    }

    // Check if user has selected any address/pincode
    // selectedAddress can be:
    // 1. null/undefined - no selection
    // 2. Object with id - full address selected
    // 3. Object without id but with area_code/pincode - pincode-only selected (valid selection)
    // Hydration/GPS can publish after this render but before its effects.
    // Read the live selection so that an older render cannot open the prompt.
    const live = fpi.getters.CUSTOM_VALUE?.(fpi.store?.getState?.()) || {};
    const currentAddress = readDeliveryAddress(fpi, selectedAddress);
    const currentCountry = live.countryDetails || countryDetails;
    const hasAnySelection =
      currentAddress &&
      (currentAddress.id ||
        currentAddress.area_code ||
        currentAddress.pincode ||
        getLocationContext(currentAddress, currentCountry));
    if (
      hasAnySelection &&
      live.isServiceabilityModalOpen &&
      live.serviceabilityModalSource === "mandatory"
    ) {
      closeServiceabilityModal();
      return;
    }
    // A persisted map location is already selected. Wait for its country
    // schema before deciding whether it needs manual replacement.
    if (
      currentAddress &&
      !currentCountry?.fields?.serviceability_fields?.length
    )
      return;

    // Only open modal if:
    // 1. Serviceability is mandatory
    // 2. No address/pincode is selected (selectedAddress is null/undefined or has no area_code/pincode/id)
    // 3. Not on order-status page
    // 4. Not on checkout page (checkout has its own address selection)
    // 5. Not on cart page (cart has its own address selection UI)
    // 6. Modal is not already open
    // A previous optional dismissal must not suppress mandatory selection.
    if (
      isServiceabilityMandatory &&
      !hasAnySelection &&
      !isOrderStatusPage &&
      !isCheckoutPage &&
      !isCartPage &&
      !isServiceabilityModalOpen
    ) {
      openServiceabilityModal({ source: "mandatory" });
    }
  }, [
    isLoading,
    isDetecting,
    selectedAddress,
    countryDetails,
    fpi,
    isServiceabilityMandatory,
    location.pathname,
    isServiceabilityModalOpen,
    openServiceabilityModal,
    closeServiceabilityModal,
    searchParams,
  ]);
  const defaultHeaderName =
    hideNavList && checkoutId ? "Select Address" : "My Cart";
  const cartBackNavigationList = ["Select Address", "Order Summary", "Payment"];

  return (
    <>
      {!isHeaderHidden && (
        <div
          className={`${styles.ctHeaderWrapper} ${enableStickyMobileSearch ? styles.stickyMobileHeader : ""} fontBody ${isListingPage ? styles.listing : ""} ${
            shouldBeTransparent && !sticky_header
              ? styles.transparentHeader
              : ""
          } ${shouldBeTransparent && sticky_header ? styles.stickyTransparentHeader : ""}`}
          ref={headerRef}
        >
          <header
            data-transparent-header={
              shouldBeTransparent && !scrolled ? "true" : "false"
            }
            className={`${styles.header} ${header_border ? styles.seperator : ""} ${
              enableTransition ? styles.enableTransition : ""
            } ${
              shouldBeTransparent
                ? styles.transparentBackground
                : styles.solidBackground
            } ${scrolled ? styles.scrolled : ""}`}
          >
            <div
              className={`${styles.headerContainer} ${
                shouldBeTransparent ? styles.paddingMobile : ""
              } basePageContainer margin0auto `}
            >
              <div
                className={`${styles.desktop}  ${
                  shouldBeTransparent ? styles.transparent_desktop : ""
                }`}
              >
                <HeaderDesktop
                  checkLogin={checkLogin}
                  fallbackLogo={fallbackLogo}
                  cartItemCount={cartItemCount}
                  globalConfig={globalConfig}
                  LoggedIn={loggedIn}
                  appInfo={appInfo}
                  navigation={HeaderNavigation}
                  wishlistCount={wishlistCount}
                  fpi={fpi}
                  isPromiseLoading={isLoading || isDetecting}
                  languageIscCode={languageIscCode}
                  isServiceability={isHeaderServiceability}
                  deliveryAddress={deliveryAddress}
                  deliveryPromise={deliveryPromise}
                  onServiceabilityClick={openHeaderLocation}
                  hideNavList={hideNavList}
                  openMiniCart={openMiniCart}
                  isMiniCartEnabled={isMiniCartEnabled}
                  shouldBeTransparent={shouldBeTransparent}
                  navigate={navigate}
                />
              </div>
              <div
                className={`${styles.mobile}  ${
                  shouldBeTransparent ? styles.transparent_mobile : ""
                }`}
              >
                <div
                  className={`${styles.mobileTop} ${styles[header_layout]} ${styles[logo_menu_alignment]}  ${
                    hideNavList &&
                    defaultHeaderName === "My Cart" &&
                    !cartBackNavigationList[currentStep] &&
                    logo_menu_alignment !== "layout_4"
                      ? styles.leftLogo
                      : ""
                  }  ${shouldBeTransparent ? styles.transparent_mobile : ""}`}
                >
                  {!hideNavList ? (
                    <Navigation
                      customClass={`${styles.left} ${styles.flexAlignCenter} ${styles[header_layout]}`}
                      fallbackLogo={fallbackLogo}
                      maxMenuLenght={12}
                      reset
                      isSidebarNav
                      onBack={showMobileBackButton ? handleMobileBack : undefined}
                      LoggedIn={loggedIn}
                      navigationList={HeaderNavigation}
                      appInfo={appInfo}
                      globalConfig={globalConfig}
                      checkLogin={checkLogin}
                      languageIscCode={languageIscCode}
                      fpi={fpi}
                    />
                  ) : (
                    <div
                      className={`${styles.back_button_container} fontHeader`}
                    >
                      {checkoutId && (
                        <span
                          className={styles.iconWrapper}
                          onClick={() => {
                            if (currentStep > 0) {
                              fpi.custom.setValue(
                                "currentStep",
                                currentStep - 1
                              );
                            } else if (currentStep === 0) {
                              fpi.custom.setValue("currentStep", null);
                              navigate("/cart/bag");
                            }
                          }}
                        >
                          <BackArrow />
                        </span>
                      )}
                      <span
                        className={
                          defaultHeaderName === "My Cart"
                            ? styles.cartPadding
                            : ""
                        }
                      >
                        {cartBackNavigationList[currentStep] ??
                          defaultHeaderName}
                      </span>
                    </div>
                  )}

                  <FDKLink
                    to="/"
                    className={`${styles.middle} ${styles.flexAlignCenter} ${
                      hideNavList &&
                      !checkoutId &&
                      logo_menu_alignment === "layout_4" &&
                      hideNavList
                        ? styles.paddingRight
                        : ""
                    } ${hideNavList && checkoutId ? styles.visibilityNone : ""}`}
                  >
                    <img
                      style={{
                        maxHeight: `${mobile_logo_max_height_header || 38}px`,
                      }}
                      className={styles.logo}
                      src={getShopLogoMobile()}
                      alt={t("resource.refund_order.name_alt_text")}
                    />
                  </FDKLink>
                  {!hideNavList && (
                    <div className={styles.right}>
                      <div
                        className={`${styles.icon} ${styles["right__icons--search"]} ${enableStickyMobileSearch ? styles.hideMobileSearch : ""}`}
                      >
                        <Search
                          globalConfig={globalConfig}
                          fpi={fpi}
                          hideTriggerOnMobile={show_mobile_icons}
                        />
                      </div>
                      {!disable_cart && button_options !== "none" && (
                        <div
                          className={
                            show_mobile_icons ? styles.hideTriggerOnMobile : ""
                          }
                        >
                          <button
                            type="button"
                            className={`${styles.headerIcon} ${styles["right__icons--bag"]}`}
                            onClick={() => {
                              if (isMiniCartEnabled) {
                                openMiniCart();
                              } else {
                                checkLogin("cart");
                              }
                            }}
                            aria-label={`${cartItemCount ?? 0} ${t("resource.header.item_in_cart")}`}
                          >
                            <CartIcon
                              className={`${styles.cart} ${styles.mobileIcon} ${styles.headerIcon}`}
                            />
                            {cartItemCount > 0 && (
                              <span className={styles.cartCount}>
                                {cartItemCount}
                              </span>
                            )}
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
                {isHeaderServiceability && !hideNavList && (
                  <button
                    className={styles.mobileBottom}
                    onClick={openHeaderLocation}
                  >
                    {isLoading || isDetecting ? (
                      <Shimmer width="100%" height="16px" />
                    ) : (
                      <>
                        <TruckIcon className={styles.truckIcon} />
                        <div className={styles.locationMeta}>
                          {!!deliveryPromise && (
                            <div className={styles.promiseTat}>
                              {deliveryPromise}
                            </div>
                          )}
                          <div className={styles.label}>
                            {deliveryAddress ||
                              t("resource.header.location_label")}
                          </div>
                        </div>
                        <AngleDownIcon className={styles.angleDownIcon} />
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>
            {!hideNavList && (
              <div className={`${styles.mobile} ${styles.i18Wrapper}`}>
                <I18Dropdown
                  fpi={fpi}
                  languageIscCode={languageIscCode}
                ></I18Dropdown>
              </div>
            )}
          </header>
        </div>
      )}
      {!isHeaderHidden &&
        enableStickyMobileSearch &&
        isMobileSearchVisible && (
          <div
            className={`${styles.stickyMobileSearch} fontBody`}
            data-mobile-header-search
            ref={mobileSearchRef}
          >
            <Search
              globalConfig={globalConfig}
              fpi={fpi}
              alwaysOnSearch
              stickyMobileSearch
              showCloseButton={false}
            />
          </div>
        )}
      {isServiceabilityModalOpen && !hideNavList && (
        <Suspense fallback={<div />}>
          <LocationModal
            fpi={fpi}
            isOpen={isServiceabilityModalOpen}
            onClose={
              isServiceabilityMandatory
                ? closeServiceabilityModal
                : dismissServiceabilityModal
            }
            onConfirm={handleLocationUpdate}
          />
        </Suspense>
      )}
      {MiniCartRenderer && <MiniCartRenderer />}
    </>
  );
}

export default Header;
