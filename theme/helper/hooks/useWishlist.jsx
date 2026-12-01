import { useState, useMemo, useRef } from "react";
import { useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import {
  ADD_WISHLIST,
  REMOVE_WISHLIST,
  FOLLOWED_PRODUCTS_ID,
} from "../../queries/wishlistQuery";
import { useSnackbar } from "./hooks";
import { WISHLIST_PAGE_SIZE } from "../constant";

const WISHLIST_MUTATION_CONCURRENCY = 5;

export const useWishlist = ({ fpi }) => {
  const { t } = useGlobalTranslation("translation");
  const [isLoading, setIsLoading] = useState(false);
  const pageSizeRef = useRef(WISHLIST_PAGE_SIZE);
  const followedList = useGlobalStore(fpi.getters.FOLLOWED_LIST);
  const { showSnackbar } = useSnackbar();

  function fetchFollowedProductsId() {
    const payload = {
      collectionType: "products",
      pageSize: pageSizeRef.current,
    };
    return fpi.executeGQL(FOLLOWED_PRODUCTS_ID, payload).then((res) => {
      return res;
    });
  }

  function addToWishList(product) {
    setIsLoading(true);
    const payload = {
      collectionType: "products",
      collectionId: product?.uid?.toString(),
    };
    return fpi
      .executeGQL(ADD_WISHLIST, payload)
      .then((res) => {
        if (res?.data?.followById?.message) {
          showSnackbar(t("resource.common.wishlist_add_success"), "success");
          return fetchFollowedProductsId().then(() => res?.data?.followById);
        }
      })
      .finally(() => {
        setIsLoading(false);
      });
  }

  function addManyToWishlist(products) {
    const uniqueProducts = [
      ...new Map(
        (products || []).filter((p) => p?.uid).map((p) => [p.uid, p])
      ).values(),
    ];
    if (uniqueProducts.length === 0) {
      return Promise.resolve({ success: true, failed: [] });
    }
    setIsLoading(true);
    const confirmed = [];
    let nextProductIndex = 0;

    function addNextProduct() {
      if (nextProductIndex >= uniqueProducts.length) {
        return Promise.resolve();
      }
      const index = nextProductIndex;
      nextProductIndex += 1;
      const product = uniqueProducts[index];
      return Promise.resolve()
        .then(() =>
          fpi.executeGQL(ADD_WISHLIST, {
            collectionType: "products",
            collectionId: product.uid.toString(),
          })
        )
        .then(
          (res) => {
            // GraphQL failures can resolve with data: null instead of rejecting.
            confirmed[index] = !!res?.data?.followById;
          },
          () => {
            // A failed request must not prevent other products being attempted.
            confirmed[index] = false;
          }
        )
        .then(addNextProduct);
    }

    return Promise.all(
      Array.from(
        {
          length: Math.min(
            WISHLIST_MUTATION_CONCURRENCY,
            uniqueProducts.length
          ),
        },
        addNextProduct
      )
    )
      .then(() => fetchFollowedProductsId())
      .then((res) => {
        // Anything the mutation did not confirm is re-checked against the
        // refreshed wishlist, so products that were already followed before
        // this call are not reported as failures.
        const followedIds = new Set(
          (res?.data?.followedListing?.items || []).map((item) =>
            String(item?.uid)
          )
        );
        const failed = uniqueProducts.filter(
          (product, index) =>
            !confirmed[index] && !followedIds.has(String(product.uid))
        );
        return { success: failed.length === 0, failed };
      })
      .finally(() => {
        setIsLoading(false);
      });
  }

  function removeFromWishlist(product, fromWishlist = false) {
    setIsLoading(true);
    const payload = {
      collectionType: "products",
      collectionId: product?.uid?.toString(),
    };
    if (fromWishlist) {
      return fpi.executeGQL(REMOVE_WISHLIST, payload).finally(() => {
        setIsLoading(false);
        showSnackbar(t("resource.common.wishlist_remove_success"), "success");
      });
    } else {
      return fpi
        .executeGQL(REMOVE_WISHLIST, payload)
        .then((res) => {
          if (res?.data?.unfollowById?.message) {
            showSnackbar(t("resource.common.wishlist_remove_success"), "success");
            return fetchFollowedProductsId().then(
              () => res?.data?.unfollowById
            );
          }
        })
        .finally(() => {
          setIsLoading(false);
        });
    }
  }

  function toggleWishlist({ product, isFollowed }) {
    if (isLoading) {
      return;
    }
    if (isFollowed) {
      removeFromWishlist(product);
    } else {
      addToWishList(product);
    }
  }

  const followedIdList = useMemo(() => {
    return followedList?.items?.map((item) => item.uid) || [];
  }, [followedList]);

  return {
    isLoading,
    followedIdList,
    followedCount: followedList?.page?.item_total || 0,
    addToWishList,
    addManyToWishlist,
    removeFromWishlist,
    toggleWishlist,
  };
};
