import React, { useState, useEffect, useMemo, useCallback, useRef, act } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { FDKLink } from "fdk-core/components";
import { convertActionToUrl, useGlobalTranslation } from "fdk-core/utils";
import styles from "./styles/navigation.less";
import HamburgerIcon from "../../assets/images/hamburger.svg";
import BackArrow from "../../assets/images/back.svg";
import CloseIcon from "../../assets/images/close.svg";
import ArrowDownIcon from "../../assets/images/arrow-down.svg";
import UserIcon from "../../assets/images/user.svg";
import WishlistIcon from "../../assets/images/single-row-wishlist.svg";
import { getLocaleDirection, isRunningOnClient } from "../../helper/utils";
import MegaMenu from "./mega-menu";
import { useParams, useLocation } from "react-router-dom";
import I18Dropdown from "./i18n-dropdown";
import MegaMenuLarge from "./mega-menu-large";
import FyImage from "@gofynd/theme-template/components/core/fy-image/fy-image";
import "@gofynd/theme-template/components/core/fy-image/fy-image.css";

function getMobileFooterPaths(config, origin) {
  const defaults = {
    home: "/",
    search: "__search__",
    wishlist: "/wishlist",
    cart: "/cart/bag",
    account: "/profile/profile-tabs",
  };
  return Object.entries(defaults).flatMap(([id, fallback]) => {
    const configured = config?.[`mobile_${id}_route`];
    const route =
      (typeof configured === "string" && configured.trim()) || fallback;
    if (route === "__search__") return [];
    try {
      const url = new URL(route, `${origin}/`);
      return url.origin === origin && ["http:", "https:"].includes(url.protocol)
        ? [url.pathname.replace(/\/+$/, "") || "/"]
        : [];
    } catch {
      return [];
    }
  });
}

function Navigation({
  fallbackLogo,
  reset,
  isSidebarNav,
  onBack,
  maxMenuLength = 0,
  customClass = {},
  navigationList,
  globalConfig,
  appInfo,
  checkLogin,
  languageIscCode,
  fpi,
  staticHeight,
}) {
  const { locale } = useParams();
  const location = useLocation();
  const { t } = useGlobalTranslation("translation");
  const [showSidebar, setShowSidebar] = useState(false);
  const [showSidebarNav, setShowSidebarNav] = useState(true);
  const [sidebarl2Nav, setSidebarl2Nav] = useState({});
  const [sidebarl3Nav, setSidebarl3Nav] = useState({});
  const [activeItem, setActiveItem] = useState(null);
  const [hoveredL2Index, setHoveredL2Index] = useState(null);
  const [l3FlyoutStyle, setL3FlyoutStyle] = useState({});
  const [isClient, setIsClient] = useState(false);
  const prevPathnameRef = useRef(location.pathname);
  const mobileFooterEnabled =
    isClient &&
    globalConfig?.show_mobile_icons &&
    !location.pathname.startsWith("/cart/checkout") &&
    !location.pathname.startsWith("/payment/");
  const mobileFooterPaths = mobileFooterEnabled
    ? getMobileFooterPaths(globalConfig, window.location.origin)
    : [];
  const hideSidebarWishlist = mobileFooterPaths.includes("/wishlist");
  const hideSidebarAccount = mobileFooterPaths.some(
    (path) => path === "/profile" || path === "/profile/profile-tabs"
  );

  const handleMouseEnter = (index) => {
    setActiveItem(index);
  };

  const handleMouseLeave = () => {
    setActiveItem(null);
    setHoveredL2Index(null);
    setL3FlyoutStyle({});
  };

  const getL3FlyoutStyle = useCallback(
    (event, itemCount = 0) => {
      if (!isRunningOnClient()) return {};

      const itemRect = event.currentTarget.getBoundingClientRect();
      const rootStyles = getComputedStyle(document.documentElement);
      const headerOffset =
        staticHeight ||
        parseFloat(rootStyles.getPropertyValue("--headerHeight")) ||
        0;
      const viewportPadding = 8;
      const maxHeight = Math.max(
        120,
        window.innerHeight - headerOffset - viewportPadding * 2
      );
      const estimatedHeight = Math.min((itemCount || 1) * 40 + 16, maxHeight);
      const minTop = headerOffset + viewportPadding;
      const maxTop = Math.max(
        minTop,
        window.innerHeight - estimatedHeight - viewportPadding
      );
      const top = Math.min(Math.max(itemRect.top, minTop), maxTop);
      const availableHeight = Math.max(
        120,
        window.innerHeight - top - viewportPadding
      );
      const style = {
        top: `${top}px`,
        maxHeight: `${availableHeight}px`,
      };

      if (getLocaleDirection(fpi) === "rtl") {
        style.right = `${window.innerWidth - itemRect.left}px`;
      } else {
        style.left = `${itemRect.right}px`;
      }

      return style;
    },
    [fpi, staticHeight]
  );

  const handleL2MouseEnter = useCallback(
    (index, event, subNavigation = []) => {
      setHoveredL2Index(index);
      setL3FlyoutStyle(getL3FlyoutStyle(event, subNavigation.length));
    },
    [getL3FlyoutStyle]
  );

  const handleL2MouseLeave = useCallback(() => {
    setHoveredL2Index(null);
    setL3FlyoutStyle({});
  }, []);

  const dropdownVariants = {
    hidden: { opacity: 0, y: -20 },
    visible: { opacity: 1, y: 0 },
  };

  const navWeightClassName = useMemo(() => {
    if (globalConfig?.nav_weight === "regular") {
      return styles.fwRegular;
    }
    if (globalConfig?.nav_weight === "bold") {
      return styles.fwBold;
    }
    return styles.fwSemibold;
  }, [globalConfig?.nav_weight]);

  const closeSidebarNav = useCallback(() => {
    setShowSidebar(false);
    setShowSidebarNav(true);
    setSidebarl2Nav({ state: false });
    setSidebarl3Nav({ state: false });
  }, []);

  useEffect(() => {
    if (reset) {
      closeSidebarNav();
    }
  }, [reset, closeSidebarNav]);

  useEffect(() => {
    if (isRunningOnClient()) {
      setIsClient(true);
      if (showSidebar) {
        document.body.classList.add("remove-scroll");
      } else {
        document.body.classList.remove("remove-scroll");
      }
      return () => {
        document.body.classList.remove("remove-scroll");
      };
    }
  }, [showSidebar]);

    useEffect(() => {
    if (!showSidebar || !isRunningOnClient()) return;

    const handleKeyDown = (event) => {
      if (event.key === "Escape" || event.key === "Esc") {
        closeSidebarNav();
      }
    };

    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showSidebar, closeSidebarNav]);

  // Close sidebar when route changes (e.g., browser back button)
  useEffect(() => {
    // Only close if pathname actually changed (not on initial mount)
    if (prevPathnameRef.current !== location.pathname) {
      closeSidebarNav();
    }
    // Update the ref to current pathname
    prevPathnameRef.current = location.pathname;
  }, [location.pathname, closeSidebarNav]);

  const isHorizontalNav = navigationList?.length > 0 && !isSidebarNav;
  const isMegaMenu =
    isHorizontalNav &&
    globalConfig?.header_mega_menu === "header_mega_menu" &&
    globalConfig?.header_layout === "double";
  const isFullWidthMegamenu =
    globalConfig?.header_mega_menu === "header_mega_menu_fullwidth" &&
    globalConfig?.header_layout === "double";
  const getNavigation = navigationList?.slice(0, maxMenuLength);

  const getShopLogoMobile = () =>
    appInfo?.mobile_logo?.secure_url ||
    appInfo?.logo?.secure_url ||
    fallbackLogo;

  const openSidebarNav = () => {
    setShowSidebar(true);
  };

  const getAnimate = (index) => {
    let animate = null;
    if (isClient) {
      if (activeItem === index) {
        animate = { opacity: 1, y: 0 };
      } else {
        animate = { opacity: 0, y: -20 };
      }
    }
    return animate;
  };

  const redirectToMenu = (menu, level) => {
    if (!menu.sub_navigation.length) {
      closeSidebarNav();
    } else {
      if (level === "l2") {
        setShowSidebarNav(false);
        setSidebarl3Nav((prev) => ({ ...prev, title: false, state: false }));
        setSidebarl2Nav({
          state: true,
          title: menu?.display,
          image: menu?.image,
          action: menu?.action,
          navigation: menu?.sub_navigation,
        });
      }
      if (level === "l3") {
        setSidebarl2Nav((prev) => ({ ...prev, state: false }));
        setSidebarl3Nav({
          state: true,
          title: menu.display,
          navigation: menu.sub_navigation,
        });
      }
    }
  };

  const goBack = (level) => {
    if (level === "l2") {
      setSidebarl2Nav((prev) => ({ ...prev, state: true }));
      setSidebarl3Nav((prev) => ({ ...prev, title: false, state: false }));
    }
    if (level === "l1") {
      setSidebarl2Nav((prev) => ({ ...prev, title: false, state: false }));
      setShowSidebarNav(true);
    }
  };

  return (
    <div className={customClass}>
      {isFullWidthMegamenu ? (
        <MegaMenuLarge
          headerNavigation={getNavigation}
          l1MenuClassName={navWeightClassName}
          staticHeight={staticHeight}
        ></MegaMenuLarge>
      ) : isMegaMenu ? (
        <MegaMenu
          headerNavigation={getNavigation}
          l1MenuClassName={navWeightClassName}
        ></MegaMenu>
      ) : isHorizontalNav ? (
        <nav
          className={`${styles.nav} ${customClass}`}
          style={{ "--navigation-header-height": `${staticHeight || 0}px` }}
        >
          <AnimatePresence>
            <motion.ul
              className={styles.l1NavigationList}
              initial={isClient ? "hidden" : undefined}
              animate={isClient ? "visible" : undefined}
              exit={isClient ? "hidden" : undefined}
              variants={dropdownVariants}
              transition={{ duration: 0.3 }}
            >
              {getNavigation?.map((l1nav, index) => (
                <li
                  key={index}
                  className={`${styles.l1NavigationList__item} h5 ${styles.flexAlignCenter} ${styles.fontBody} ${navWeightClassName}`}
                  onMouseEnter={() => handleMouseEnter(index)}
                  onMouseLeave={handleMouseLeave}
                >
                  {l1nav?.action?.page?.type === "external" ? (
                    <a
                      href={l1nav?.action?.page?.query?.url[0]}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <span
                        className={`${styles.menuTitle} ${styles.flexAlignCenter}`}
                      >
                        <span>{l1nav.display}</span>
                        {l1nav.sub_navigation?.length > 0 && (
                          <ArrowDownIcon
                            className={`${styles.menuIcon} ${styles.dropdownIcon}`}
                          />
                        )}
                      </span>
                    </a>
                  ) : (
                    <FDKLink action={l1nav?.action}>
                      <span
                        className={`${styles.menuTitle} ${styles.flexAlignCenter}`}
                      >
                        <span>{l1nav.display}</span>
                        {l1nav.sub_navigation?.length > 0 && (
                          <ArrowDownIcon
                            className={`${styles.menuIcon} ${styles.dropdownIcon}`}
                          />
                        )}
                      </span>
                    </FDKLink>
                  )}

                  <AnimatePresence>
                    {l1nav?.sub_navigation?.length > 0 && (
                      <motion.div
                        className={styles.l2NavigationListWrapper}
                        initial={isClient ? { opacity: 0, y: -20 } : null}
                        animate={() => getAnimate(index)}
                        exit={isClient ? { opacity: 0, y: -20 } : null}
                        transition={{ duration: 0.3 }}
                      >
                        <ul className={styles.l2NavigationList}>
                          {l1nav.sub_navigation.map((l2nav, l2Index) => (
                            <li
                              key={`${l2nav.display}_${l2Index}_${index}`}
                              className={`${styles.l2NavigationList__item} b1 ${styles.fontBody}`}
                              onMouseEnter={(event) =>
                                handleL2MouseEnter(
                                  l2Index,
                                  event,
                                  l2nav.sub_navigation
                                )
                              }
                              onMouseLeave={handleL2MouseLeave}
                            >
                              <div
                                className={
                                  styles["l2NavigationList__item--container"]
                                }
                              >
                                <FDKLink
                                  action={l2nav?.action}
                                  className={
                                    styles["l2NavigationList__item--wrapper"]
                                  }
                                >
                                  <span
                                    className={`${styles.menuItem} ${styles.flexAlignCenter} ${styles.justifyBetween}`}
                                  >
                                    <span>{l2nav.display}</span>
                                    {l2nav?.sub_navigation?.length > 0 && (
                                      <ArrowDownIcon
                                        className={`${styles.menuIcon} ${styles.arrowRightIcon}`}
                                      />
                                    )}
                                  </span>
                                </FDKLink>
                                <AnimatePresence>
                                  {l2nav.sub_navigation.length > 0 &&
                                    hoveredL2Index === l2Index && (
                                      <motion.ul
                                        className={styles.l3NavigationList}
                                        style={l3FlyoutStyle}
                                        initial={
                                          isClient
                                            ? { opacity: 0, x: -20 }
                                            : null
                                        }
                                        animate={
                                          isClient ? { opacity: 1, x: 0 } : null
                                        }
                                        exit={
                                          isClient
                                            ? { opacity: 0, x: -20 }
                                            : null
                                        }
                                        transition={{ duration: 0.3 }}
                                      >
                                        {l2nav.sub_navigation.map(
                                          (l3nav, l3Index) => (
                                            <li
                                              key={`${l3nav.display}_${l3Index}_${l2Index}_${index}`}
                                              className={`${styles.l3NavigationList__item} b1 ${styles.fontBody}`}
                                            >
                                              <FDKLink
                                                action={l3nav?.action}
                                                className={`${styles["l3NavigationList__item--wrapper"]}`}
                                              >
                                                <span
                                                  className={`${styles.menuItem} ${styles.flexAlignCenter}`}
                                                >
                                                  <span>{l3nav.display}</span>
                                                </span>
                                              </FDKLink>
                                            </li>
                                          )
                                        )}
                                      </motion.ul>
                                    )}
                                </AnimatePresence>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </li>
              ))}
            </motion.ul>
          </AnimatePresence>
        </nav>
      ) : null}
      <button
        className={`${styles.icon} ${styles.flexCenter}`}
        style={{ display: isSidebarNav ? "flex" : "none" }}
        type="button"
        onClick={onBack || openSidebarNav}
        aria-label={onBack ? t("resource.common.back") : "open navigation"}
      >
        {onBack ? (
          <BackArrow className={`${styles.backIcon} ${styles.menuIcon}`} />
        ) : (
          <HamburgerIcon
            className={`${styles.hamburgerIcon} ${styles.menuIcon}`}
          />
        )}
      </button>
      {/* Sidebar If */}
      <div>
        <motion.div
          className={`${styles.sidebar}`}
          initial={{ x: getLocaleDirection(fpi) === "rtl" ? "100%" : "-100%" }} // Start off-screen to the left
          animate={{
            x: showSidebar
              ? 0
              : getLocaleDirection(fpi) === "rtl"
                ? "100%"
                : "-100%",
          }} // Animate to 0 when open, back to -100% when closed
          transition={{ duration: 0.3, ease: "easeInOut" }}
          style={{
            position: "fixed",
            top: 0,
            insetInlineStart: 0,
            height: "100%",
          }}
        >
          <div
            className={`${styles.sidebar__header} ${styles.flexAlignCenter} ${styles.justifyBetween}`}
            style={{
              display: "flex",
            }}
          >
            <FDKLink link="/">
              <img
                style={{
                  maxHeight: `${globalConfig?.mobile_logo_max_height || 24}px`,
                }}
                className={styles.logo}
                src={getShopLogoMobile()}
                loading="lazy"
                alt={t("resource.header.shop_logo_mobile_alt_text")}
              />
            </FDKLink>
            <button
              type="button"
              className={styles.closeIcon}
              onClick={closeSidebarNav}
              aria-label={t("resource.facets.close_alt")}
            >
              <CloseIcon
                className={`${styles.menuIcon} ${styles.crossIcon} ${styles.sidebarIcon}`}
              />
            </button>
          </div>
          <nav className={styles.sidebar__navigation}>
            <ul
              key="l1_Nav"
              style={{ display: showSidebarNav ? "block" : "none" }}
            >
              {navigationList.map((nav, index) => (
                <li
                  key={`${nav.display}-${index}`}
                  className={`${styles["sidebar__navigation--item"]} ${styles.flexAlignCenter} ${styles.justifyBetween} ${styles.fontBody} h5`}
                >
                  {nav?.action?.page?.type === "external" ? (
                    <a
                      href={nav?.action?.page?.query?.url[0]}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={styles.navLink}
                      onClick={() => {
                        setShowSidebar(false);
                        closeSidebarNav();
                      }}
                    >
                      {nav.display}
                    </a>
                  ) : convertActionToUrl(nav?.action) ? (
                    <FDKLink
                      className={styles.navLink}
                      action={nav?.action}
                      onClick={() => {
                        setShowSidebar(false);
                        closeSidebarNav();
                      }}
                    >
                      {nav.display}
                    </FDKLink>
                  ) : (
                    <span
                      onClick={() => {
                        if (nav.sub_navigation?.length > 0) {
                          redirectToMenu(nav, "l2");
                        } else {
                          setShowSidebar(false);
                          closeSidebarNav();
                        }
                      }}
                      className={styles.textEllipsis}
                    >
                      {nav.display}
                    </span>
                  )}
                  {nav?.sub_navigation?.length > 0 && (
                    <div onClick={() => redirectToMenu(nav, "l2")}>
                      <ArrowDownIcon
                        className={`${styles.arrowRightIcon} ${styles.sidebarIcon} ${styles.menuIcon}`}
                        style={{
                          display: "block",
                        }}
                      />
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {sidebarl2Nav.state && (
              <ul key="l2_Nav">
                <li
                  onClick={() => goBack("l1")}
                  className={`${styles["sidebar__navigation--item"]} ${
                    styles.title
                  } ${styles.flexAlignCenter} ${styles.justifyStart} ${
                    styles.fontBody
                  } b1`}
                  style={{ display: sidebarl2Nav.title ? "flex" : "none" }}
                >
                  <ArrowDownIcon
                    className={`${styles.arrowLeftIcon} ${styles.sidebarIcon} ${styles.menuIcon}`}
                  />
                  <span className={styles.textEllipsis}>
                    {sidebarl2Nav.title}
                  </span>
                </li>
                {sidebarl2Nav.navigation.map((nav, index) => (
                  <li
                    key={`l2_${nav.display}_${index}`}
                    className={`${styles["sidebar__navigation--item"]} ${
                      styles.flexAlignCenter
                    } ${styles.justifyBetween} ${styles.fontBody} h5`}
                  >
                    {convertActionToUrl(nav?.action) ? (
                      <FDKLink
                        className={`${styles.navLink} ${styles.textEllipsis}`}
                        action={nav?.action}
                        onClick={() => {
                          goBack("l1");
                          closeSidebarNav();
                        }}
                      >
                        {nav.display}
                      </FDKLink>
                    ) : (
                      <span
                        onClick={() => {
                          if (nav?.sub_navigation?.length) {
                            redirectToMenu(nav, "l3");
                          } else {
                            goBack("l1");
                            closeSidebarNav();
                          }
                        }}
                        className={styles.textEllipsis}
                      >
                        {nav.display}
                      </span>
                    )}
                    {nav?.sub_navigation?.length > 0 && (
                      <div onClick={() => redirectToMenu(nav, "l3")}>
                        <ArrowDownIcon
                          className={`${styles.arrowRightIcon} ${styles.sidebarIcon} ${styles.menuIcon}`}
                          style={{
                            display: "block",
                          }}
                        />
                      </div>
                    )}
                  </li>
                ))}
                {!!sidebarl2Nav?.image && (
                  <div className={styles.navigationImage}>
                    <FDKLink action={sidebarl2Nav?.action}>
                      <FyImage
                        src={sidebarl2Nav.image}
                        sources={[
                          { breakpoint: { min: 1728 }, width: 725 },
                          { breakpoint: { min: 1512 }, width: 634 },
                          { breakpoint: { min: 1296 }, width: 542 },
                          { breakpoint: { min: 1080 }, width: 447 },
                          { breakpoint: { min: 900 }, width: 370 },
                          { breakpoint: { min: 720 }, width: 294 },
                          { breakpoint: { min: 0 }, width: 260 },
                        ]}
                        defer={true}
                        alt={sidebarl2Nav?.title}
                        isFixedAspectRatio={false}
                      />
                    </FDKLink>
                  </div>
                )}
              </ul>
            )}
            {sidebarl3Nav.state && (
              <ul key="l3_Nav">
                <li
                  onClick={() => goBack("l2")}
                  className={`${styles["sidebar__navigation--item"]} ${
                    styles.title
                  } ${styles.flexAlignCenter} ${styles.justifyStart} ${
                    styles.fontBody
                  } b1`}
                  style={{ display: sidebarl3Nav.title ? "flex" : "none" }}
                >
                  <ArrowDownIcon
                    className={`${styles.arrowLeftIcon} ${styles.sidebarIcon} ${styles.menuIcon}`}
                    style={{
                      display: "block",
                    }}
                  />

                  <span className={styles.textEllipsis}>
                    {sidebarl3Nav.title}
                  </span>
                </li>
                {sidebarl3Nav.navigation.map((nav, index) => (
                  <li
                    key={`l3_${nav.display}_${index}`}
                    className={`${styles["sidebar__navigation--item"]} ${
                      styles.flexAlignCenter
                    } ${styles.justifyBetween} ${styles.fontBody} h5`}
                  >
                    {convertActionToUrl(nav?.action) ? (
                      <FDKLink
                        action={nav?.action}
                        className={styles.navLink}
                        onClick={() => {
                          goBack("l2");
                          closeSidebarNav();
                        }}
                      >
                        {nav.display}
                      </FDKLink>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          goBack("l2");
                          closeSidebarNav();
                        }}
                        className={styles.textEllipsis}
                      >
                        {nav.display}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </nav>

          <div className={styles.sidebar__footer}>
            <button
              type="button"
              className={`${styles["sidebar__footer--item"]} ${styles.account} ${styles.flexAlignCenter} ${styles.fontBody} h5 ${
                hideSidebarAccount ? styles.hideFooterItemOnMobile : ""
              } `}
              onClick={() => {
                checkLogin("profile_mobile");
                setShowSidebar(false);
              }}
            >
              <UserIcon
                className={`${styles.user} ${styles["sidebar-icon"]} ${styles.menuIcon}`}
              />
              <span>{t("resource.header.account_text")}</span>
            </button>
            <button
              type="button"
              className={`${styles["sidebar__footer--item"]} ${
                styles.wishlist
              } ${styles.flexAlignCenter} ${styles.fontBody} h5 ${
                hideSidebarWishlist ? styles.hideFooterItemOnMobile : ""
              }`}
              onClick={() => {
                checkLogin("wishlist");
                setShowSidebar(false);
              }}
            >
              <WishlistIcon
                className={`${styles.menuIcon}  ${styles.sidebarIcon}${styles.wishlist}`}
              />
              <span>{t("resource.common.breadcrumb.wishlist")}</span>
            </button>
            <div
              className={`${styles.mobile} ${styles.i18Wrapper} ${styles.languageWrapper}`}
            >
              <I18Dropdown
                fpi={fpi}
                languageIscCode={languageIscCode}
              ></I18Dropdown>
            </div>
          </div>
        </motion.div>
      </div>
      {/* eslint-disable jsx-a11y/no-static-element-interactions */}
      <div
        className={`${styles.overlay} ${showSidebar ? styles.show : ""} `}
        onClick={closeSidebarNav}
      />
    </div>
  );
}

export default Navigation;
