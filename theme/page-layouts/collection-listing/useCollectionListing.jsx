import { useMemo, useState, useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import useSortModal from "./useSortModal";
import useFilterModal from "./useFilterModal";
import {
  COLLECTION_DETAILS,
  COLLECTION_WITH_ITEMS,
} from "../../queries/collectionsQuery";
import { FOLLOWED_PRODUCTS_IDS } from "../../queries/wishlistQuery";
import { WISHLIST_PAGE_SIZE } from "../../helper/constant";
import {
  getProductImgAspectRatio,
  getListingProductImageEffects,
  isRunningOnClient,
  getAlgoliaLocationDetail,
  getSelectedPincode,
} from "../../helper/utils";
import productPlaceholder from "../../assets/images/placeholder3x4.png";
import useAddToCartModal from "../plp/useAddToCartModal";
import { useWishlist, useAccounts, useThemeConfig } from "../../helper/hooks";
import useInternational from "../../components/header/useInternational";
import {
  useNavigate,
  useGlobalTranslation,
  useGlobalStore,
} from "fdk-core/utils";
import { prefetchCache } from "../../helper/prefetch-cache";
import { withRequestContext } from "../../helper/request-context";
import useListingScrollRestoration from "../plp/useListingScrollRestoration";

const INFINITE_PAGE_SIZE = 12;
const PAGES_TO_SHOW = 5;
const PAGE_OFFSET = 2;
const COLLECTION_SCROLL_RESTORE_STATE = [
  { customKey: "customCollectionList", stateKey: "collectionListData" },
  { customKey: "customCollection", stateKey: "collectionData" },
];

const useCollectionListing = ({ fpi, slug, props }) => {
  const { t } = useGlobalTranslation("translation");
  const location = useLocation();
  const navigate = useNavigate();
  const { toggleWishlist, followedIdList, followedCount } = useWishlist({
    fpi,
  });

  // Refresh wishlist IDs when collection loads if store appears incomplete (e.g. after Wishlist → Collection).
  useEffect(() => {
    if (followedCount > 0 && (followedIdList?.length ?? 0) < followedCount) {
      fpi
        .executeGQL(FOLLOWED_PRODUCTS_IDS, { pageSize: WISHLIST_PAGE_SIZE })
        .catch(() => {});
    }
  }, [fpi, slug, followedCount, followedIdList?.length]);
  const { isInternational, i18nDetails, defaultCurrency } = useInternational({
    fpi,
  });
  const { globalConfig, listingPrice } = useThemeConfig({
    fpi,
    page: "collection-listing",
  });
  const {
    product_number = true,
    loading_options = "pagination",
    page_size = 12,
    back_top = true,
    in_new_tab = true,
    hide_brand = false,
    grid_desktop = 4,
    grid_tablet = 3,
    grid_mob = 1,
    show_add_to_cart = true,
    card_cta_text = t("resource.common.add_to_cart"),
    desktop_banner,
    mobile_banner,
    button_link,
    img_resize = 300,
    img_resize_mobile = 500,
  } = Object.entries(props).reduce((acc, [key, { value }]) => {
    acc[key] = value;
    return acc;
  }, {});

  const pageSize =
    loading_options === "infinite" ? INFINITE_PAGE_SIZE : Number(page_size);

  const addToCartConfigs = {
    mandatory_pincode: props.mandatory_pincode?.value,
    hide_single_size: props.hide_single_size?.value,
    preselect_size: props.preselect_size?.value,
    show_size_guide: props.show_size_guide?.value,
    tax_label: props.tax_label?.value,
    size_selection_style: props.size_selection_style?.value,
  };

  const {
    headerHeight = 0,
    isCollectionsSsrFetched,
    customCollectionList,
    customCollection,
  } = useGlobalStore(fpi.getters.CUSTOM_VALUE);

  const {
    name: collectionName,
    description: collectionDesc,
    seo,
  } = customCollection || {};
  const {
    filters = [],
    sort_on: sortOn,
    page: pageInfo,
    items,
  } = customCollectionList || {};

  const canRestoreScroll =
    loading_options === "infinite" || loading_options === "view_more";
  const {
    hasSavedState,
    savedState,
    isRestoringFromSavedState: isRestoringFromPDP,
    createProductNavigationHandler,
  } = useListingScrollRestoration({
    fpi,
    location,
    canRestoreScroll,
    restoreState: COLLECTION_SCROLL_RESTORE_STATE,
  });

  // Same key shape as usePrefetchCollectionOnHover. Built at the moment of use
  // so a prefetch made under a different currency/country/location (e.g.
  // before a header country switch) is never reused.
  const getPrefetchKey = () => withRequestContext(`collection-${slug}`);
  // Prefetch only ever stores unfiltered page-1 data. If the current URL
  // has any query params (filters, sort, page_no), the cached payload
  // does not match this request — bypass the cache so we don't render
  // the wrong products. Cache is only safe to consume on clean URLs.
  const isCacheUsable = () =>
    typeof window !== "undefined" && !location?.search;

  // Read cache once at mount — used by all three useState initializers below.
  // Must be a useState so the value is captured at first render only.
  const [_initialCache] = useState(() => {
    if (isCollectionsSsrFetched) return null;
    if (!isCacheUsable()) return null;
    return prefetchCache.get(getPrefetchKey());
  });

  const [productList, setProductList] = useState(() => {
    if (isRunningOnClient() && hasSavedState && savedState) {
      return savedState.productList;
    }
    return _initialCache
      ? (_initialCache.collectionItems?.items ?? undefined)
      : items || undefined;
  });

  const currentPage = pageInfo?.current ?? 1;

  const [apiLoading, setApiLoading] = useState(() => {
    if (isRunningOnClient() && hasSavedState) {
      return false;
    }
    return _initialCache ? false : !isCollectionsSsrFetched;
  });

  const [isPageLoading, setIsPageLoading] = useState(() => {
    if (isRunningOnClient() && hasSavedState) {
      return false;
    }
    return _initialCache ? false : !isCollectionsSsrFetched;
  });

  // Tracks a hard failure of the collection-items fetch so the section can
  // show an explicit error state instead of a silent empty grid.
  const [isPageError, setIsPageError] = useState(false);

  const locationDetails = useGlobalStore(fpi?.getters?.LOCATION_DETAILS);
  const {
    user_plp_columns = {
      desktop: Number(grid_desktop),
      tablet: Number(grid_tablet),
      mobile: Number(grid_mob),
    },
  } = useGlobalStore(fpi?.getters?.CUSTOM_VALUE) ?? {};

  const isAlgoliaEnabled = globalConfig?.algolia_enabled || false;

  // Initialize state based on URL params to prevent flash on page refresh
  const getInitialResetFilterDisable = () => {
    if (typeof window === "undefined") return true; // SSR: default to hidden
    try {
      const searchParams = new URLSearchParams(location?.search);
      const resetableFilterKeys =
        Array.from(searchParams.keys())?.filter?.(
          (i) => !["q", "sort_on", "page_no"].includes(i)
        ) ?? [];
      return !resetableFilterKeys?.length;
    } catch {
      return true; // Default to hidden on error
    }
  };

  const [isResetFilterDisable, setIsResetFilterDisable] = useState(
    getInitialResetFilterDisable
  );

  const addToCartModalProps = useAddToCartModal({
    fpi,
    pageConfig: addToCartConfigs,
  });

  const breadcrumb = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      {
        label: t("resource.common.breadcrumb.collections"),
        link: "/collections",
      },
      { label: collectionName },
    ],
    [collectionName]
  );

  const isClient = useMemo(() => isRunningOnClient(), []);

  useEffect(() => {
    // Reset in cleanup so SSR-fetched data is preserved on initial mount.
    // Fires when slug changes or component unmounts — not on first render.
    return () => {
      fpi.custom.setValue("isCollectionsSsrFetched", false);
    };
  }, [slug]);

  useEffect(() => {
    if (!isCollectionsSsrFetched && isAlgoliaEnabled) {
      fpi.executeGQL(COLLECTION_DETAILS, { slug }).then((res) => {
        fpi.custom.setValue("customCollection", res?.data?.collection);
      });
    }
  }, [isAlgoliaEnabled]);

  // Always check URL params to determine if reset button should be disabled
  // This runs independently of isCollectionsSsrFetched to ensure correct state on page refresh
  useEffect(() => {
    if (!isClient) return;

    const searchParams = new URLSearchParams(location?.search);

    const resetableFilterKeys =
      Array.from(searchParams.keys())?.filter?.(
        (i) => !["q", "sort_on", "page_no"].includes(i)
      ) ?? [];
    setIsResetFilterDisable(!resetableFilterKeys?.length);
  }, [location?.search, isClient]);

  // Identifies which collection/filters/page-size the rendered grid belongs to.
  // A refetch with the same key was triggered only by a LOCATION_DETAILS change
  // (e.g. a pincode check in the quick-add modal, which re-runs the LOCALITY
  // query and replaces the location object). The grid is still correct, so it
  // should refresh in the background instead of flashing the full PLP shimmer.
  const lastListingKeyRef = useRef(null);

  useEffect(() => {
    const listingKey = `${slug}|${location?.search || ""}|${pageSize}`;
    const isLocationOnlyRefetch = lastListingKeyRef.current === listingKey;
    lastListingKeyRef.current = listingKey;

    // Skip API call if we're restoring from saved state
    if (isRestoringFromPDP.current) {
      isRestoringFromPDP.current = false;
      return;
    }

    const pageSizeChanged =
      pageInfo?.size != null && Number(pageInfo.size) !== pageSize;

    if (
      !isCollectionsSsrFetched ||
      locationDetails ||
      location?.search ||
      pageSizeChanged
    ) {
      // Build payload — needed for both cache-miss and background-refetch paths
      const searchParams = isClient
        ? new URLSearchParams(location?.search)
        : null;
      const pageNo = Number(searchParams?.get("page_no"));
      // Only consult the prefetch cache when the URL is clean (no filters,
      // sort, or page_no). Prefetched data is unfiltered page 1; consuming
      // it for any other request would render the wrong products.
      const cacheUsable = isCacheUsable() && !pageSizeChanged;
      // One key per run: get/getPending/delete and the pending callback below
      // must all address the same entry.
      const CACHE_KEY = getPrefetchKey();
      const cached = cacheUsable ? prefetchCache.get(CACHE_KEY) : null;
      const pending = cacheUsable ? prefetchCache.getPending(CACHE_KEY) : null;

      // If no immediate cache hit and we have stale data from a previous collection,
      // set loading so the section shows blank instead of wrong products.
      // Skipped for location-only refetches: the grid already shows this
      // collection, so it updates in place when the response lands.
      if (
        !isCollectionsSsrFetched &&
        !isLocationOnlyRefetch &&
        !cached?.collectionItems &&
        !pending
      ) {
        setIsPageLoading(true);
      }

      const payload = {
        slug,
        pageType: "number",
        first: pageSize,
        search: appendDelimiter(searchParams?.toString()) || undefined,
        sortOn: searchParams?.get("sort_on") || undefined,
      };
      if (loading_options === "pagination") payload.pageNo = pageNo || 1;

      if (cached?.collectionItems) {
        // Cache hit: render instantly with prefetched data (no shimmer)
        fpi.custom.setValue("customCollectionList", cached.collectionItems);
        fpi.custom.setValue("customCollection", cached.collection);
        setProductList(cached.collectionItems?.items || []);
        setApiLoading(false);
        setIsPageLoading(false);
        prefetchCache.delete(CACHE_KEY);
        // If prefetch fetched fewer items than page_size (e.g. prefetch=12, page_size=24),
        // silently refetch in background — no loading state, data updates when it arrives
        const prefetchedCount = cached.collectionItems?.items?.length ?? 0;
        if (prefetchedCount < pageSize) {
          fetchProducts(payload);
        }
        return;
      }

      // Prefetch in-flight: piggyback on it instead of starting a duplicate request
      if (pending) {
        let cancelled = false;
        pending.then(() => {
          if (cancelled) return;
          const result = prefetchCache.get(CACHE_KEY);
          if (result?.collectionItems) {
            // Prefetch landed — use it
            fpi.custom.setValue("customCollectionList", result.collectionItems);
            fpi.custom.setValue("customCollection", result.collection);
            setProductList(result.collectionItems?.items || []);
            setApiLoading(false);
            setIsPageLoading(false);
            prefetchCache.delete(CACHE_KEY);
          } else {
            // Prefetch failed or returned no data — fall back to normal fetch
            fetchProducts(payload);
          }
        });
        return () => {
          cancelled = true;
        }; // cancel on unmount or dep change
      }

      // No cache, no in-flight — fetch normally
      fetchProducts(payload);
    }
  }, [location?.search, locationDetails, slug, pageSize, pageInfo?.size]);

  const convertQueryParamsForAlgolia = () => {
    if (typeof window === "undefined") return "";
    const params = new URLSearchParams(location?.search);
    const filterParams = [];

    const skipKeys = new Set(["sort_on", "siteTheme", "page_no", "q"]);

    params.forEach((value, key) => {
      if (skipKeys.has(key)) return;

      const decodedValue = decodeURIComponent(value);

      // Check if the key already exists in the filterParams
      const existingParam = filterParams.find((param) =>
        param.startsWith(`${key}:`)
      );

      if (existingParam) {
        // If the key already exists, append the new value using "||"
        const updatedParam = `${existingParam}||${decodedValue}`;
        filterParams[filterParams.indexOf(existingParam)] = updatedParam;
      } else {
        // Otherwise, add the key-value pair
        filterParams.push(`${key}:${decodedValue}`);
      }
    });

    // Join all the filters with ":::"
    return filterParams.join(":::");
  };

  const fetchProducts = (payload, append = false) => {
    setApiLoading(true);
    setIsPageError(false);

    if (isAlgoliaEnabled) {
      const BASE_URL = `${window.location.origin}/ext/search/application/api/v1.0/collections/${slug}/items`;

      const url = new URL(BASE_URL);
      url.searchParams.append(
        "page_id",
        payload?.pageNo === 1 || !payload?.pageNo ? "*" : payload?.pageNo - 1
      );
      url.searchParams.append("page_size", payload?.first);

      const filterQuery = convertQueryParamsForAlgolia();

      if (payload?.sortOn) {
        url.searchParams.append("sort_on", payload?.sortOn);
      }
      if (filterQuery) {
        url.searchParams.append("f", filterQuery);
      }

      fetch(url, {
        headers: {
          "x-location-detail": getAlgoliaLocationDetail({
            countryCode: i18nDetails?.countryCode,
            pincode: getSelectedPincode(fpi),
          }),
          "x-currency-code":
            i18nDetails?.currency?.code || defaultCurrency?.code,
        },
      })
        .then((response) => response.json())
        .then((data) => {
          const productDataNormalization = data.items?.map((item) => ({
            ...item,
            media: item.medias,
          }));

          data.page.current = payload?.pageNo;

          const productList = {
            filters: data?.filters,
            items: productDataNormalization,
            page: data?.page,
            sort_on: data?.sort_on,
          };
          setApiLoading(false);
          fpi.custom.setValue("customCollectionList", productList);
          if (append) {
            setProductList((prevState) => {
              return prevState.concat(productList?.items || []);
            });
          } else {
            setProductList(productList?.items || []);
          }
        })
        .catch((err) => {
          console.error("Collection items fetch failed (Algolia):", err);
          if (!append) {
            setIsPageError(true);
          }
        })
        .finally(() => {
          setIsPageLoading(false);
          setApiLoading(false);
        });
    } else {
      fpi
        .executeGQL(COLLECTION_WITH_ITEMS, payload)
        .then((res) => {
          if (res.errors) {
            throw res.errors[0];
          }
          fpi.custom.setValue(
            "customCollectionList",
            res?.data?.collectionItems
          );
          fpi.custom.setValue("customCollection", res?.data?.collection);
          if (append) {
            setProductList((prevState) => {
              return prevState.concat(res?.data?.collectionItems?.items || []);
            });
          } else {
            setProductList(res?.data?.collectionItems?.items || []);
          }
          setApiLoading(false);
        })
        .catch((err) => {
          console.error("Collection items fetch failed:", err);
          if (!append) {
            setIsPageError(true);
          }
        })
        .finally(() => {
          setIsPageLoading(false);
          setApiLoading(false);
        });
    }
  };

  const handleLoadMoreProducts = () => {
    const searchParams = isClient
      ? new URLSearchParams(location?.search)
      : null;
    const payload = {
      slug,
      pageNo: currentPage + 1,
      pageType: "number",
      first: pageSize,
      search: appendDelimiter(searchParams?.toString()) || undefined,
      sortOn: searchParams?.get("sort_on") || undefined,
    };
    fetchProducts(payload, true);
  };

  function appendDelimiter(queryString) {
    const searchParams = isClient ? new URLSearchParams(queryString) : null;
    const params = Array.from(searchParams?.entries() || []);

    // Get valid filter keys from the filters array
    const validFilterKeys = new Set(
      (filters || []).map((filter) => filter?.key?.name).filter(Boolean)
    );
    // On first client-side navigation the store's filters aren't populated yet,
    // so validFilterKeys is empty. Without this fallback every param (including
    // brand/category) would be dropped, producing an unfiltered query that
    // returns all products. Fall back to a denylist of reserved params instead.
    const hasKnownFilters = validFilterKeys.size > 0;
    const reservedKeys = new Set(["page_no", "sort_on", "q", "siteTheme"]);

    const result = params.reduce((acc, [key, value]) => {
      if (!reservedKeys.has(key)) {
        // Only include filters that are in the valid filter keys list once the
        // store has loaded them; otherwise keep all non-reserved params.
        if (!hasKnownFilters || validFilterKeys.has(key)) {
          acc.push(`${key}:${value}`);
        }
      }
      return acc;
    }, []);
    // Append ::: to each parameter except the last one
    return result.join(":::");
  }

  const handleFilterUpdate = ({ filter, item }) => {
    const searchParams = isClient
      ? new URLSearchParams(location?.search)
      : null;
    const {
      key: { name, kind },
    } = filter;
    const { value, is_selected } = item;

    if (kind === "range") {
      if (value) searchParams?.set(name, value);
      else searchParams?.delete(name);
    } else if (!searchParams?.has(name, value) && !is_selected) {
      searchParams?.append(name, value);
    } else {
      searchParams?.delete(name, value);
    }
    searchParams?.delete("page_no");
    navigate?.(
      location?.pathname +
        (searchParams?.toString() ? `?${searchParams.toString()}` : ""),
      { replace: true }
    );
  };

  const handleSortUpdate = (value) => {
    const searchParams = isClient
      ? new URLSearchParams(location?.search)
      : null;
    if (value) {
      searchParams?.set("sort_on", value);
    } else {
      searchParams?.delete("sort_on");
    }
    searchParams?.delete("page_no");
    navigate?.(
      location?.pathname +
        (searchParams?.toString() ? `?${searchParams.toString()}` : ""),
      { replace: true }
    );
  };

  function resetFilters() {
    const searchParams = isClient
      ? new URLSearchParams(location?.search)
      : null;
    filters.forEach((filter) => {
      searchParams?.delete(filter.key.name);
    });
    searchParams?.delete("page_no");
    navigate?.(
      location?.pathname +
        (searchParams?.toString() ? `?${searchParams.toString()}` : ""),
      { replace: true }
    );
  }

  const getPageUrl = (pageNo) => {
    const searchParams = isClient
      ? new URLSearchParams(location?.search)
      : null;
    searchParams?.set("page_no", pageNo);
    return `${location?.pathname}?${searchParams?.toString()}`;
  };

  const getStartPage = ({ current, totalPageCount }) => {
    const index = Math.max(current - PAGE_OFFSET, 1);
    const lastIndex = Math.max(totalPageCount - PAGES_TO_SHOW + 1, 1);

    if (index <= 1) {
      return 1;
    } else if (index > lastIndex) {
      return lastIndex;
    } else {
      return index;
    }
  };

  const paginationProps = useMemo(() => {
    if (!pageInfo) {
      return;
    }
    const {
      current,
      has_next: hasNext,
      has_previous: hasPrevious,
      item_total,
    } = pageInfo || {};
    const totalPageCount = Math.ceil(item_total / pageSize);
    const startingPage = getStartPage({ current, totalPageCount });

    const displayPageCount = Math.min(totalPageCount, PAGES_TO_SHOW);

    const pages = [];
    for (let i = 0; i < displayPageCount; i++) {
      pages.push({
        link: getPageUrl(startingPage + i),
        index: startingPage + i,
      });
    }

    return {
      current: current || 1,
      hasNext,
      hasPrevious,
      prevPageLink: hasPrevious ? getPageUrl(current - 1) : "",
      nextPageLink: hasNext ? getPageUrl(current + 1) : "",
      pages,
    };
  }, [pageInfo]);

  const handleColumnCountUpdate = ({ screen, count }) => {
    fpi.custom.setValue("user_plp_columns", {
      ...user_plp_columns,
      [screen]: count,
    });
  };

  const filterList = useMemo(() => {
    const searchParams = isClient
      ? new URLSearchParams(location?.search)
      : null;

    return (filters ?? []).map((filter) => {
      const isNameInQuery =
        searchParams?.has(filter?.key?.name) ||
        filter?.values?.some(({ is_selected }) => is_selected);
      return { ...filter, isOpen: isNameInQuery };
    });
  }, [filters, location?.search]);

  const isFilterOpen = filterList.some((filter) => filter.isOpen);

  if (!isFilterOpen && filterList.length > 0) {
    filterList[0].isOpen = true;
  }

  const { openSortModal, ...sortModalProps } = useSortModal({
    sortOn,
    handleSortUpdate,
  });
  const { openFilterModal, ...filterModalProps } = useFilterModal({
    filters: filterList,
    resetFilters,
    handleFilterUpdate,
  });
  const { isLoggedIn, openLogin } = useAccounts({ fpi });

  const handleWishlistToggle = (data) => {
    if (!isLoggedIn) {
      openLogin();
      return;
    }
    toggleWishlist(data);
  };

  const selectedFilters = useMemo(() => {
    const searchParams = isRunningOnClient()
      ? new URLSearchParams(location?.search)
      : null;

    return filterList?.reduce((acc, curr) => {
      const selectedValues = curr?.values?.filter(
        (filter) =>
          searchParams?.getAll(curr?.key?.name).includes(filter?.value) ||
          filter?.is_selected
      );

      if (selectedValues.length > 0) {
        return [...acc, { key: curr?.key, values: selectedValues }];
      }

      return acc;
    }, []);
  }, [filterList]);

  const imgSrcSet = useMemo(() => {
    if (globalConfig?.img_hd) {
      return [];
    }
    return [
      { breakpoint: { min: 481 }, width: img_resize },
      { breakpoint: { max: 480 }, width: img_resize_mobile },
    ];
  }, [globalConfig?.img_hd, img_resize, img_resize_mobile]);

  const handleProductNavigation = createProductNavigationHandler({
    productList,
    items,
    stateToSave: {
      collectionListData: customCollectionList,
      collectionData: customCollection,
    },
  });

  return {
    seo,
    isProductCountDisplayed: product_number,
    isScrollTop: back_top,
    isBrand: !hide_brand,
    isSaleBadge: globalConfig?.show_sale_badge,
    isCustomBadge: globalConfig?.show_custom_badge,
    isPrice: globalConfig?.show_price,
    imgSrcSet,
    isResetFilterDisable,
    isProductOpenInNewTab: in_new_tab,
    breadcrumb,
    title: collectionName,
    description: collectionDesc || "",
    productCount: pageInfo?.item_total,
    columnCount: user_plp_columns,
    filterList,
    selectedFilters,
    sortList: sortOn,
    productList: productList || items || [],
    isProductLoading: apiLoading,
    isPageError,
    banner: {
      desktopBanner: desktop_banner,
      mobileBanner: mobile_banner,
      redirectLink: button_link,
    },
    isPageLoading,
    loadingOption: loading_options,
    listingPrice,
    paginationProps,
    sortModalProps,
    filterModalProps,
    followedIdList,
    isImageFill: globalConfig?.img_fill,
    imageBackgroundColor: globalConfig?.img_container_bg,
    imagePlaceholder: productPlaceholder,
    showAddToCart:
      !isInternational && show_add_to_cart && !globalConfig?.disable_cart,
    actionButtonText: card_cta_text || t("resource.common.add_to_cart"),
    addToCartModalProps,
    stickyFilterTopOffset: headerHeight + 30,
    globalConfig,
    aspectRatio: getProductImgAspectRatio(globalConfig),
    onResetFiltersClick: resetFilters,
    onColumnCountUpdate: handleColumnCountUpdate,
    onSortUpdate: handleSortUpdate,
    onFilterUpdate: handleFilterUpdate,
    onFilterModalBtnClick: openFilterModal,
    onSortModalBtnClick: openSortModal,
    filterToggle: globalConfig?.filter_toggle_button,
    onWishlistClick: handleWishlistToggle,
    onViewMoreClick: handleLoadMoreProducts,
    onLoadMoreProducts: handleLoadMoreProducts,
    // New function to handle product navigation
    onProductNavigation: handleProductNavigation,
    showColorVariants: globalConfig?.show_color_variants,
    imageEffects: getListingProductImageEffects(globalConfig, props),
  };
};

export default useCollectionListing;
