import React, { useEffect, useState } from "react";
import {
  useGlobalStore,
  useGlobalTranslation,
  useNavigate,
} from "fdk-core/utils";
import { useLocation } from "react-router-dom";
import { SectionRenderer } from "fdk-core/components";

import { useThemeConfig } from "../helper/hooks";
import { checkoutGuard } from "../helper/auth-guard";
import styles from "../styles/single-page-checkout.less";
import { getHelmet } from "../providers/global-provider";
import Loader from "../components/loader/loader";
import CheckoutAddressConfirmation from "../page-layouts/single-checkout/address/checkout-address-confirmation";
import {
  needsDeliveryAddress,
  readDeliveryAddress,
  ownsDeliveryAddress,
  clearDeliveryAddressId,
} from "../helper/delivery-address-selection";
import useDeliveryAddressOwnership from "../helper/hooks/useDeliveryAddressOwnership";
import { CheckoutProvider } from "../sections/checkout";

function SingleCheckoutPage({ fpi }) {
  const page = useGlobalStore(fpi.getters.PAGE) || {};
  const { globalConfig } = useThemeConfig({ fpi });
  const { t } = useGlobalTranslation("translation");
  const { selectedAddress } = useGlobalStore(fpi.getters.CUSTOM_VALUE) || {};
  const navigate = useNavigate();
  const location = useLocation();
  const [isLocationHydrated, setIsLocationHydrated] = useState(false);
  // Resolve browser persistence before mounting address/payment sections. Those
  // sections can otherwise auto-select the old address during a direct revisit.
  useEffect(() => setIsLocationHydrated(true), []);
  const deliveryAddress = readDeliveryAddress(fpi, selectedAddress);
  const currentParams = new URLSearchParams(location.search);
  const urlAddressId = currentParams.get("address_id");
  const ownership = useDeliveryAddressOwnership(fpi, [
    urlAddressId,
    deliveryAddress?.id,
  ]);
  const accountAddressInvalid =
    ownership.identity !== "guest" &&
    !ownership.pending &&
    !ownership.failed &&
    [urlAddressId, deliveryAddress?.id]
      .filter(Boolean)
      .some((id) => !ownsDeliveryAddress(ownership.addresses, id));
  const isAddressRequired =
    needsDeliveryAddress(deliveryAddress) || accountAddressInvalid;
  const confirmationRequested = currentParams.get("confirm_address") === "true";
  const isConfirmationPending =
    ownership.pending ||
    isAddressRequired ||
    (confirmationRequested &&
      (!deliveryAddress?.id ||
        String(deliveryAddress.id) !== currentParams.get("address_id")));
  useEffect(() => {
    if (
      !isLocationHydrated ||
      ownership.pending ||
      ownership.failed ||
      !isAddressRequired
    )
      return;
    if (
      accountAddressInvalid &&
      deliveryAddress?.id &&
      !ownsDeliveryAddress(ownership.addresses, deliveryAddress.id)
    )
      clearDeliveryAddressId(fpi, deliveryAddress);
    if (confirmationRequested && !(accountAddressInvalid && urlAddressId))
      return;
    const params = new URLSearchParams();
    const currentParams = new URLSearchParams(location.search);
    if (currentParams.has("id")) params.set("id", currentParams.get("id"));
    if (currentParams.has("buy_now"))
      params.set("buy_now", currentParams.get("buy_now"));
    params.set("confirm_address", "true");
    navigate(`/cart/checkout?${params.toString()}`, { replace: true });
  }, [
    isLocationHydrated,
    isAddressRequired,
    confirmationRequested,
    location.search,
    navigate,
    fpi,
    ownership.pending,
    ownership.failed,
    ownership.addresses,
    accountAddressInvalid,
    urlAddressId,
    deliveryAddress,
  ]);

  const { sections = [] } = page || {};

  if (ownership.failed)
    return (
      <div role="alert">
        {t("resource.common.address.address_load_failure")}
        <button type="button" onClick={ownership.retry}>
          {t("resource.common.retry", { defaultValue: "Retry" })}
        </button>
      </div>
    );
  if (
    !isLocationHydrated ||
    ownership.identity === "member:" ||
    (ownership.pending && (!confirmationRequested || !ownership.hasChecked)) ||
    (isAddressRequired && !confirmationRequested)
  )
    return <Loader />;
  if (page?.value !== "single-page-checkout") return <Loader />;
  const checkout = (
    <>
      {page?.value === "single-page-checkout" && (
        <>
          {getHelmet({
            title: "Checkout",
            description: t("resource.checkout.seo_description"),
            robots: "noindex, nofollow",
            ogType: "website",
          })}
          <div className="basePageContainer margin0auto fontBody">
            <div className={styles.checkoutContainer}>
              <div className={styles.leftPanel}>
                <SectionRenderer
                  sections={sections.filter(
                    (section) => section.canvas === "left_panel"
                  )}
                  fpi={fpi}
                  globalConfig={globalConfig}
                />
              </div>
              <div className={styles.rightPanel}>
                <SectionRenderer
                  sections={sections.filter(
                    (section) => section.canvas === "right_panel"
                  )}
                  fpi={fpi}
                  globalConfig={globalConfig}
                />
              </div>
            </div>
          </div>
        </>
      )}
    </>
  );
  return isConfirmationPending ? (
    <CheckoutAddressConfirmation
      key={`${ownership.identity}:${currentParams.get("id") || ""}:${currentParams.get("buy_now") || "false"}`}
      fpi={fpi}
      addresses={
        ownership.identity === "guest" ? undefined : ownership.addresses
      }
    >
      {checkout}
    </CheckoutAddressConfirmation>
  ) : (
    <CheckoutProvider
      key={`${ownership.identity}:${currentParams.get("id") || ""}:${currentParams.get("buy_now") || "false"}`}
      globalConfig={globalConfig}
    >
      {checkout}
    </CheckoutProvider>
  );
}

export const sections = JSON.stringify([
  {
    canvas: {
      value: "left_panel",
      label: "Left Panel",
    },
    attributes: {
      page: "single-page-checkout",
    },
  },
  {
    canvas: {
      value: "right_panel",
      label: "Right Panel",
    },
    attributes: {
      page: "single-page-checkout",
    },
  },
]);

SingleCheckoutPage.authGuard = checkoutGuard;

export default SingleCheckoutPage;
