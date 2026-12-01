import React, { useState, useEffect, useRef } from "react";
import { useFPI } from "fdk-core/utils";
import { useLocation, useNavigate } from "react-router-dom";
import { FDKLink } from "fdk-core/components";
import styles from "./mobile-navigation.less";
import { useThemeConfig } from "../../helper/hooks";
import useHeader from "../header/useHeader";
import HomeIcon from "../../assets/images/home-mobile-icon.svg";
import SearchIcon from "../../assets/images/search-mobile-icon.svg";
import CartIcon from "../../assets/images/single-row-cart-mobile-icon.svg";
import HeartIcon from "../../assets/images/wishlist-mobile-icon.svg";
import UserIcon from "../../assets/images/user-mobile-icon.svg";

const normalizePath = (path) => path.replace(/\/+$/, "") || "/";
const matchesSection = (path, section) =>
  path === section || path.startsWith(`${section}/`);

// Resolve configured links from the storefront root, independently of the
// current page. Only local destinations can have a badge or active state.
function resolveNavigation(destination, origin) {
  try {
    const url = new URL(destination, `${origin}/`);
    if (url.origin !== origin || !["http:", "https:"].includes(url.protocol)) {
      return { route: destination, path: null, search: "", badge: null };
    }
    const path = normalizePath(url.pathname);
    let badge = null;
    if (path === "/cart" || path === "/cart/bag") badge = "cart";
    if (path === "/wishlist") badge = "wishlist";
    return {
      route: `${url.pathname}${url.search}${url.hash}`,
      path,
      search: url.search,
      badge,
    };
  } catch {
    return { route: destination, path: null, search: "", badge: null };
  }
}

function isNavigationActive(destination, location, openSearch = false) {
  const currentPath = normalizePath(location.pathname);
  const currentQuery = new URLSearchParams(location.search);
  if (openSearch) {
    return matchesSection(currentPath, "/products") && currentQuery.has("q");
  }
  const { path, search } = destination;
  if (!path) return false;
  const queryMatches = [...new URLSearchParams(search)].every(([key, value]) =>
    currentQuery.getAll(key).includes(value)
  );
  if (!queryMatches) return false;
  if (path === "/") return currentPath === "/";
  if (path === "/cart" || path === "/cart/bag") {
    return matchesSection(currentPath, "/cart");
  }
  if (path === "/profile/profile-tabs") {
    return (
      matchesSection(currentPath, "/profile") ||
      matchesSection(currentPath, "/auth")
    );
  }
  return matchesSection(currentPath, path);
}

const STICKY_BOTTOM_OFFSET_STYLES = `
  [data-mobile-footer="true"] [class*="stickyFooter"],
  [data-mobile-footer="true"] [class*="stickyBtnContainer"],
  [data-mobile-footer="true"] [class*="actionContainer"],
  [data-mobile-footer="true"] #sticky-add-to-cart,
  [data-mobile-footer="true"] [class*="mobileStickyButtonWrapper"],
  [data-mobile-footer="true"] [class*="stickyActionBar"],
  [data-mobile-footer="true"] [class*="modal"]:not([class*="modalContainer"]),
  [data-mobile-footer="true"] [data-order-status-modal="true"],
  [data-mobile-footer="true"] [data-order-filter-modal="true"],
  [data-mobile-footer="true"] [data-logout-modal="true"] {
    bottom: var(--mobile-nav-height, 56px) !important;
  }
  [data-mobile-footer="true"] [class*="modal"]:not([class*="modalContainer"]),
  [data-mobile-footer="true"] [data-order-status-modal="true"],
  [data-mobile-footer="true"] [data-logout-modal="true"] {

  }
  [data-mobile-footer="true"] [data-order-filter-modal="true"] {
    z-index: 1000 !important;
  }
  [data-mobile-footer="true"] [class*="stickyContainer"] {
    position: absolute !important;
    width: 100% !important;
    bottom: var(--mobile-nav-height, 56px) !important;
  }
  [data-mobile-footer="true"] [class*="deliveryAddressModal"] {
    align-self: flex-start !important;
  }
  [data-mobile-footer="true"] [class*="deliveryAddressModal"] [class*="deliveryAddressHeader"] {
    flex-shrink: 0 !important;
  }
  [data-mobile-footer="true"] [class*="addAddressModalContainer"],
  [data-mobile-footer="true"] [class*="addressModalContainer"] {
    max-height: calc(100dvh - var(--mobile-nav-height, 56px) - env(safe-area-inset-bottom, 0px)) !important;
    max-height: calc(100vh - var(--mobile-nav-height, 56px) - env(safe-area-inset-bottom, 0px)) !important;
  }
  
`;

const navigationRoutes = [
  {
    value: "/",
    text: "Home",
  },
  {
    value: "__search__",
    text: "Search",
  },
  {
    value: "/products",
    text: "All products",
  },
  {
    value: "/categories",
    text: "Categories",
  },
  {
    value: "/brands",
    text: "Brands",
  },
  {
    value: "/collections",
    text: "Collections",
  },
  {
    value: "/wishlist",
    text: "Wishlist",
  },
  {
    value: "/cart/bag",
    text: "Cart",
  },
  {
    value: "/profile/profile-tabs",
    text: "Account",
  },
];

const MOBILE_NAVIGATION_ICONS = [
  { id: "home", defaultRoute: "/", label: "Home", Icon: HomeIcon },
  { id: "search", defaultRoute: "", label: "Search", Icon: SearchIcon },
  {
    id: "wishlist",
    defaultRoute: "/wishlist",
    label: "Wishlist",
    Icon: HeartIcon,
  },
  { id: "cart", defaultRoute: "/cart/bag", label: "Cart", Icon: CartIcon },
  {
    id: "account",
    defaultRoute: "/profile/profile-tabs",
    label: "Account",
    Icon: UserIcon,
  },
];

function NavigationIcon({ src, Icon }) {
  const [failedSrc, setFailedSrc] = useState(null);
  return src && src !== failedSrc ? (
    <img
      className={styles.mobileFooter__customIcon}
      src={src}
      alt=""
      onError={() => setFailedSrc(src)}
    />
  ) : (
    <Icon />
  );
}

function MobileFooter({ fpi: fpiProp }) {
  const fpiFromContext = useFPI();
  const fpi = fpiProp ?? fpiFromContext;
  const { globalConfig } = useThemeConfig({ fpi });
  const { cartItemCount, wishlistCount, loggedIn } = useHeader(fpi);
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const [isMobile, setIsMobile] = useState(false);
  const searchFocusTimer = useRef(null);
  // A permanent hidden input that's always part of the React tree (so iOS
  // has it laid out from the start). We focus this synchronously inside the
  // user gesture on Search tap to open the on-screen keyboard, then transfer
  // focus to the real search input once the overlay finishes animating in.
  const keyboardPrimerRef = useRef(null);

  const showMobileIcons = globalConfig?.show_mobile_icons ?? false;
  const isCartOrCheckout =
    pathname.startsWith("/cart/checkout") || pathname.startsWith("/payment/");

  useEffect(() => {
    if (typeof window !== "undefined") {
      const mq = window.matchMedia("(max-width: 767px)");
      setIsMobile(mq.matches);

      const handler = (e) => setIsMobile(e.matches);

      if (mq.addEventListener) {
        mq.addEventListener("change", handler);
      } else if (mq.addListener) {
        mq.addListener(handler);
      }

      return () => {
        if (mq.removeEventListener) {
          mq.removeEventListener("change", handler);
        } else if (mq.removeListener) {
          mq.removeListener(handler);
        }
      };
    }
  }, []);

  if (!isMobile || !showMobileIcons || isCartOrCheckout) {
    return null;
  }

  const navigationItems = MOBILE_NAVIGATION_ICONS.map((item) => {
    const configuredRoute = globalConfig?.[`mobile_${item.id}_route`];
    const customRoute =
      typeof configuredRoute === "string" ? configuredRoute.trim() : "";
    const destination = customRoute || item.defaultRoute;
    const openSearch =
      destination === "__search__" || (item.id === "search" && !customRoute);
    const resolved = resolveNavigation(destination, window.location.origin);
    const selected = navigationRoutes.find(
      (option) => option.value === resolved.path
    );
    return {
      ...item,
      route: openSearch ? "" : resolved.route,
      badge: openSearch ? null : resolved.badge,
      isActive: isNavigationActive(resolved, { pathname, search }, openSearch),
      openSearch,
      iconUrl: globalConfig?.[`mobile_${item.id}_icon`],
      label:
        selected?.text || (customRoute ? `Open ${customRoute}` : item.label),
    };
  });

  // Cancel any pending focus-transfer from a previous search tap. Blur the
  // primer first so iOS doesn't carry a "pending focus" state into the next
  // user gesture (which would otherwise pop the keyboard at an unexpected
  // moment, e.g. when tapping Home immediately after Search).
  const cancelPendingSearchFocus = () => {
    if (!searchFocusTimer.current) return;
    clearTimeout(searchFocusTimer.current);
    searchFocusTimer.current = null;
    if (
      typeof document !== "undefined" &&
      keyboardPrimerRef.current &&
      document.activeElement === keyboardPrimerRef.current
    ) {
      keyboardPrimerRef.current.blur();
    }
  };

  // The Search component is rendered multiple times in the page (desktop
  // header + mobile header) and they all share id="searchInput", so plain
  // getElementById would return the FIRST match — usually the desktop one
  // hidden via display:none on mobile. Walk all matches and pick the one
  // that's actually rendered (offsetParent !== null is null only for
  // display:none ancestors, exactly the case for the hidden desktop copy).
  const findVisibleSearchInput = () => {
    if (typeof document === "undefined") return null;
    const candidates = document.querySelectorAll("#searchInput");
    for (let i = 0; i < candidates.length; i += 1) {
      if (candidates[i].offsetParent !== null) {
        return candidates[i];
      }
    }
    return candidates[0] || null;
  };

  const handleIconClick = ({ openSearch }) => {
    cancelPendingSearchFocus();

    if (openSearch) {
      // iOS Safari only opens the on-screen keyboard if focus() is called
      // synchronously inside a user gesture, on an element the browser
      // considers visible (opacity > 0, dimensions > 0, in layout, not
      // covered). The real search input sits inside a motion.div that's at
      // opacity:0 / scaleY:0 when closed, so focusing it directly is
      // silently ignored.
      //
      // Strategy: focus a tiny pre-rendered "keyboard primer" input that's
      // always part of the React tree (so iOS already has it laid out). We
      // force a reflow before focus to make absolutely sure iOS has its
      // bounding rect. Then trigger the overlay open. After the animation,
      // we transfer focus to the real (visible) search input — iOS keeps
      // the keyboard open across that input-to-input transfer.
      const primer = keyboardPrimerRef.current;
      if (primer) {
        // Force layout/reflow so iOS has registered the primer's bounds
        // before we call focus() inside the gesture. Without this, focus
        // can be silently dropped on some iOS versions.
        // eslint-disable-next-line no-unused-expressions
        primer.offsetHeight;
        primer.focus({
          preventScroll: !!globalConfig?.sticky_mobile_header_search,
        });
      }

      if (fpi?.custom?.setValue) {
        fpi.custom.setValue("openHeaderSearch", Date.now());
      }

      // Transfer focus to the real input after the overlay animates open.
      // 350ms is a small buffer over the 300ms motion.div animation so the
      // input is fully rendered (opacity:1, scaleY:1) when we focus it.
      const timerId = setTimeout(() => {
        const realInput = findVisibleSearchInput();
        if (realInput) {
          // Revealing the header search must not scroll the page and hide it again.
          realInput.focus({
            preventScroll: !!globalConfig?.sticky_mobile_header_search,
          });
          // Place caret at end of any existing value
          if (typeof realInput.setSelectionRange === "function") {
            const len = (realInput.value || "").length;
            try {
              realInput.setSelectionRange(len, len);
            } catch (_) {
              // Some input types throw on setSelectionRange — safe to ignore
            }
          }
        }
        searchFocusTimer.current = null;
      }, 350);
      searchFocusTimer.current = timerId;
      return;
    }

    // For non-search icons, drop focus from any input that may have been left
    // focused (e.g. the keyboard primer or the real search input). On iOS, a
    // focused input combined with a fresh user gesture can pop the keyboard
    // unexpectedly.
    if (
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement &&
      (document.activeElement.tagName === "INPUT" ||
        document.activeElement.tagName === "TEXTAREA")
    ) {
      document.activeElement.blur();
    }
  };

  const handleMobileNavigation = (event) => {
    // Let map popups close through their own handlers before links or Search
    // run. A mandatory location prompt can reject closing and navigation.
    const canNavigate = window.dispatchEvent(
      new CustomEvent("fynd:mobile-navigation", { cancelable: true })
    );
    if (!canNavigate) {
      event.preventDefault();
      event.stopPropagation();
    }
    return canNavigate;
  };

  return (
    <>
      <style>{STICKY_BOTTOM_OFFSET_STYLES}</style>
      {/* Permanent off-screen keyboard primer — focused synchronously inside
          a user gesture to wake up the iOS Safari on-screen keyboard before
          the real search input becomes visible. Pre-rendering it (instead of
          createElement-on-tap) ensures iOS has its layout box registered. */}
      <input
        ref={keyboardPrimerRef}
        type="text"
        inputMode="search"
        aria-hidden="true"
        tabIndex={-1}
        autoComplete="off"
        style={{
          position: "fixed",
          top: "50%",
          left: 0,
          width: "1px",
          height: "1px",
          opacity: 0.01,
          fontSize: "16px", // prevents iOS auto-zoom on focus
          border: "none",
          outline: "none",
          padding: 0,
          margin: 0,
          zIndex: 2147483647,
        }}
      />
      <div
        className={styles.mobileFooter}
        onClickCapture={handleMobileNavigation}
      >
        {navigationItems.map((item) => {
          const {
            id,
            label,
            Icon,
            iconUrl,
            route,
            openSearch,
            badge,
            isActive,
          } = item;
          const ItemLink = openSearch ? "div" : FDKLink;
          const showCartCount = badge === "cart" && cartItemCount > 0;
          const showWishlistCount =
            badge === "wishlist" && wishlistCount > 0 && loggedIn;
          const showCount = showCartCount || showWishlistCount;
          const count = showCartCount
            ? cartItemCount
            : showWishlistCount
              ? wishlistCount
              : 0;

          return (
            <ItemLink
              key={id}
              {...(!openSearch ? { to: route, target: "_self" } : {})}
              className={`${styles.mobileFooter__icon} ${isActive ? styles.mobileFooter__iconActive : ""}`}
              aria-current={isActive ? "page" : undefined}
              aria-label={`${label}${showCount ? ` (${count} items)` : ""}`}
              role={openSearch ? "button" : undefined}
              tabIndex={0}
              onClick={() => handleIconClick(item)}
              onKeyDown={(e) => {
                if (openSearch && (e.key === "Enter" || e.key === " ")) {
                  e.preventDefault();
                  if (handleMobileNavigation(e)) handleIconClick(item);
                }
              }}
            >
              <span className={styles.mobileFooter__iconWrapper}>
                <NavigationIcon src={iconUrl} Icon={Icon} />
                {showCount && (
                  <span
                    className={styles.mobileFooter__count}
                    aria-hidden="true"
                  >
                    {count}
                  </span>
                )}
              </span>
            </ItemLink>
          );
        })}
      </div>
    </>
  );
}

export default MobileFooter;
