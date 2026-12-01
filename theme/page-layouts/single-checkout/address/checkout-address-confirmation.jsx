import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useState,
  useCallback,
} from "react";
import { useFPI, useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import { useSearchParams } from "react-router-dom";
import SingleAddress from "@gofynd/theme-template/page-layouts/single-checkout/address/single-address";
import PriceBreakup from "@gofynd/theme-template/components/price-breakup/price-breakup";
import Coupon from "@gofynd/theme-template/page-layouts/cart/Components/coupon/coupon";
import Comment from "@gofynd/theme-template/page-layouts/cart/Components/comment/comment";
import Stepper from "@gofynd/theme-template/components/stepper/stepper";
import SvgWrapper from "@gofynd/theme-template/components/core/svgWrapper/SvgWrapper";
import { BlockRenderer } from "fdk-core/components";
import "@gofynd/theme-template/page-layouts/single-checkout/address/single-address.css";
import useAddress from "./useAddress";
import { useGoogleMapConfig } from "../../../helper/hooks";
import { loadCheckoutConfirmation } from "../../../helper/checkout-confirmation";
import Loader from "../../../components/loader/loader";
import useCartCoupon from "../../cart/useCartCoupon";
import useCartComment from "../../cart/useCartComment";
import TrustBadges from "../../../components/trust-badges-block/trust-badges";
import styles from "./checkout-address-confirmation.less";

const stayOnAddress = () => {};
export const CheckoutAddressConfirmationContext = createContext(null);

function AddressLoadError({ retry }) {
  const { t } = useGlobalTranslation("translation");
  return (
    <div role="alert">
      {t("resource.common.address.address_selection_failure")}
      <button type="button" onClick={retry}>
        {t("resource.common.retry", { defaultValue: "Retry" })}
      </button>
    </div>
  );
}

// Only the address hook mounts here. Payment and shipment effects cannot use a
// previous cart address while the customer is confirming the header location.
function AddressStep({ fpi }) {
  const address = useAddress(stayOnAddress, stayOnAddress, fpi, {
    requireConfirmation: true,
  });
  const { isCheckoutMap, mapApiKey } = useGoogleMapConfig({ fpi });
  const loggedIn = useGlobalStore(fpi.getters.LOGGED_IN);
  const configuration = useGlobalStore(fpi.getters.CONFIGURATION) || {};
  return (
    <SingleAddress
      address={address}
      showShipment={false}
      showPayment={false}
      setShowShipment={stayOnAddress}
      setShowPayment={stayOnAddress}
      mapApiKey={mapApiKey}
      showGoogleMap={isCheckoutMap}
      isGuestUser={!loggedIn}
      acceptOrder={configuration.app_features?.order?.enabled}
      showPaymentOptions={stayOnAddress}
    />
  );
}

function ConfirmationCoupon({ fpi, cart }) {
  const coupon = useCartCoupon({ fpi, cartData: cart, currentStepIdx: 0 });
  return (
    <Coupon
      {...coupon}
      currencySymbol={cart.currency?.symbol}
      currencyCode={cart.currency?.code}
    />
  );
}

function ConfirmationComment({ fpi, cart }) {
  const comment = useCartComment({ fpi, cartData: cart });
  return <Comment {...comment} />;
}

// Keep the configured layout visible without mounting checkout's payment,
// shipment or default-address effects before explicit address confirmation.
export function CheckoutConfirmationSection({
  blocks = [],
  globalConfig = {},
}) {
  const fpi = useFPI();
  const { loaded, failed, retry } = useContext(
    CheckoutAddressConfirmationContext
  );
  const { t } = useGlobalTranslation("translation");
  const cart = useGlobalStore(fpi.getters.CART_ITEMS) || {};
  const steps = [
    { label: t("resource.checkout.address") },
    { label: t("resource.checkout.summary") },
    { label: t("resource.checkout.payment") },
  ];
  return (
    <div className={`${styles.blocks} fontBody`}>
      {blocks.map((block, index) => {
        const key = `${block.type}_${index}`;
        switch (block.type) {
          case "stepper":
            return (
              <div key={key} className={styles.mobileStepper}>
                <Stepper steps={steps} currentStepIdx={0} />
              </div>
            );
          case "delivery_header":
            if (failed) return <AddressLoadError key={key} retry={retry} />;
            return loaded ? (
              <AddressStep key={key} fpi={fpi} />
            ) : (
              <Loader key={key} />
            );
          case "order_summary":
          case "payment_method":
            return (
              <div
                key={key}
                className={styles.pendingStep}
                aria-disabled="true"
              >
                <SvgWrapper
                  svgSrc={
                    block.type === "order_summary"
                      ? "two-number"
                      : "three-number"
                  }
                />
                <span>
                  {t(
                    block.type === "order_summary"
                      ? "resource.checkout.order_summary"
                      : "resource.checkout.select_payment_method"
                  )}
                </span>
              </div>
            );
          case "coupons":
            return loaded ? (
              <ConfirmationCoupon key={key} fpi={fpi} cart={cart} />
            ) : null;
          case "comment":
            return loaded ? (
              <ConfirmationComment key={key} fpi={fpi} cart={cart} />
            ) : null;
          case "price_breakup":
            return (
              <PriceBreakup
                key={key}
                breakUpValues={cart.breakup_values?.display || []}
                cartItemCount={cart.user_cart_items_count || 0}
                currencySymbol={cart.currency?.symbol}
                isLoading={!loaded}
                showItemsCount
                showTotalDiscount={
                  globalConfig.show_cart_discount_preview !== false
                }
              />
            );
          case "trust_badges":
            return <TrustBadges key={key} />;
          case "customSection":
            return <BlockRenderer key={key} block={block} />;
          default:
            // Place-order actions become available after address confirmation.
            return null;
        }
      })}
    </div>
  );
}

export default function CheckoutAddressConfirmation({
  fpi,
  children,
  addresses,
}) {
  const [params, setParams] = useSearchParams();
  const cartId = params.get("id");
  const buyNow = params.get("buy_now") === "true";
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const retry = useCallback(() => setAttempt((value) => value + 1), []);
  const confirmation = useMemo(
    () => ({ loaded, failed, retry }),
    [loaded, failed, retry]
  );
  const hasVerifiedAddresses = Array.isArray(addresses);
  useEffect(() => {
    let active = true;
    setLoaded(false);
    setFailed(false);
    loadCheckoutConfirmation(fpi, {
      cartId,
      buyNow,
      addresses: hasVerifiedAddresses ? addresses : undefined,
      isCurrent: () => active,
    })
      .then((cart) => {
        if (!active || !cart) return;
        const resolvedId = cart.id || cart.cart_id;
        if (resolvedId && String(resolvedId) !== cartId) {
          setParams(
            (current) => {
              const next = new URLSearchParams(current);
              next.set("id", String(resolvedId));
              return next;
            },
            { replace: true }
          );
          return;
        }
        setLoaded(true);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [fpi, cartId, buyNow, attempt, hasVerifiedAddresses, setParams]);
  let content = <Loader />;
  if (failed) content = <AddressLoadError retry={retry} />;
  else if (loaded) content = <AddressStep fpi={fpi} />;
  return (
    <CheckoutAddressConfirmationContext.Provider value={confirmation}>
      {children || content}
    </CheckoutAddressConfirmationContext.Provider>
  );
}
