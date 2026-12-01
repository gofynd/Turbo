import React, { useEffect, useState, useMemo } from "react";
import {
  convertUTCDateToLocalDate,
  formatLocale,
  translateDynamicLabel,
} from "../../../../helper/utils";
import {
  useDeliverPromise,
  useGoogleMapConfig,
  useThemeFeature,
} from "../../../../helper/hooks";
import styles from "./delivery-info.less"; // Import the module CSS
import DeliveryIcon from "../../../../assets/images/delivery.svg";
import LocationIcon from "../../../../assets/images/location-on.svg";
import FyndLogoIcon from "../../../../assets/images/fynd-logo.svg";
import { useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import useHyperlocal from "../../../../components/header/location-modal/useHyperlocal";
import Shimmer from "../../../../components/shimmer/shimmer";

function DeliveryInfo({
  className,
  isLoading,
  selectPincodeError,
  deliveryPromise,
  pincode,
  pincodeErrorMessage,
  checkPincode,
  setPincodeErrorMessage,
  pincodeInput,
  isValidDeliveryLocation,
  deliveryLocation,
  isServiceabilityPincodeOnly,
  fpi,
  showLogo = false,
  availableFOCount,
  isCrossBorderOrder = false,
  onPincodeChange,
  pincodeShakeTrigger = 0,
  isPriceLoading = false,
}) {
  const { t } = useGlobalTranslation("translation");
  const { language, countryCode } = useGlobalStore(fpi.getters.i18N_DETAILS);
  const locale = language?.locale;
  const [postCode, setPostCode] = useState(pincode || "");
  const [tatMessage, setTatMessage] = useState("");
  const [pincodeLoading, setPincodeLoading] = useState(false);
  const { getFormattedPromise } = useDeliverPromise({ fpi });
  const { isServiceability, deliveryAddress } = useHyperlocal(fpi);
  const { isHeaderMap } = useGoogleMapConfig({ fpi });
  const { isCrossBorderOrder: isCrossBorderOrderFromHook } = useThemeFeature({
    fpi,
  });
  const { displayName, maxLength, validatePincode } = pincodeInput;

  useEffect(() => {
    setPostCode(pincode || "");
  }, [pincode, countryCode]);

  // Use prop value if provided, otherwise use from hook
  const shouldHideDeliveryPromise =
    isCrossBorderOrder || isCrossBorderOrderFromHook;

  useEffect(() => {
    if (isValidDeliveryLocation) {
      getDeliveryDate();
      setPincodeLoading(false);
    }
  }, [deliveryPromise, isValidDeliveryLocation]);

  useEffect(() => {
    if (pincodeErrorMessage) {
      setPincodeLoading(false);
    }
  }, [pincodeErrorMessage]);

  const getDeliveryDate = () => {
    setTatMessage(getFormattedPromise(deliveryPromise));
  };

  async function changePostCode(pincode) {
    setPostCode(pincode);
    setTatMessage("");
    setPincodeErrorMessage("");
    onPincodeChange?.(pincode);

    const isValid = validatePincode(pincode);
    if (isValid === true) {
      setPincodeLoading(true);
      try {
        await checkPincode(pincode);
      } finally {
        setPincodeLoading(false);
      }
    } else {
      setPincodeLoading(false);
    }
  }

  const handlePincodeSubmit = async (pincode) => {
    setTatMessage("");
    const result = validatePincode(pincode);
    if (result !== true) {
      setPincodeErrorMessage(result);
      return;
    }
    setPincodeErrorMessage("");
    setPincodeLoading(true);
    try {
      await checkPincode(pincode);
    } finally {
      setPincodeLoading(false);
    }
  };

  const deliveryLoc = () => {
    return (
      <>
        <h4 className={`${styles.deliveryLabel} b2`}>
          {t("resource.common.address.select_delivery_location")}
        </h4>
        <div
          key={pincodeShakeTrigger}
          className={`${styles.delivery} ${
            pincodeShakeTrigger ? styles.pincodeShake : ""
          }`}
        >
          <input
            autoComplete="off"
            value={postCode}
            placeholder={t("resource.product.check_delivery_time")}
            className={`b2 ${styles.pincodeInput} ${styles.fontBody}`}
            type="text"
            maxLength={maxLength}
            onChange={(e) => changePostCode(e?.target?.value)}
          />
          <button
            type="button"
            className={`${styles.button} ${styles.fontBody}`}
            onClick={() => handlePincodeSubmit(postCode)}
            disabled={!postCode.length}
          >
            <span className={`${styles.flexAlignCenter}`}>
              {t("resource.facets.check")}
              <DeliveryIcon pincode className={styles.deliveryIcon} />
            </span>
          </button>
        </div>
        {selectPincodeError && !pincodeErrorMessage.length && (
          <div className={`captionNormal ${styles.emptyPincode}`}>
            {t("resource.product.enter_valid_pincode", {
              displayName,
            })}
          </div>
        )}
      </>
    );
  };

  const selectedLocation = useMemo(() => {
    if (isServiceability) {
      return deliveryAddress;
    }
    if (!isServiceabilityPincodeOnly && isValidDeliveryLocation) {
      return deliveryLocation;
    }
    return "";
  }, [
    isServiceability,
    deliveryAddress,
    isServiceabilityPincodeOnly,
    isValidDeliveryLocation,
    deliveryLocation,
  ]);

  const getDeliveryField = () => {
    // Hide delivery location when international is enabled and seller country != location country
    if (isCrossBorderOrder) {
      return null;
    }
    if (isServiceability || !isServiceabilityPincodeOnly) {
      return (
        <DeliveryLocation
          {...{
            isServiceability,
            isServiceabilityPincodeOnly,
            selectedLocation,
            fpi,
          }}
        />
      );
    }
    if (isServiceabilityPincodeOnly) {
      return deliveryLoc();
    }
    return null;
  };

  if (isLoading) {
    return (
      <div className={`${styles.deliveryInfo} ${className}`}>
        <Shimmer height="90px" />
      </div>
    );
  }

  return (
    <div className={`${styles.deliveryInfo} ${className}`}>
      <div className={styles.deliveryInfoWrapper}>
        {getDeliveryField()}
        {!pincodeErrorMessage &&
          !selectPincodeError &&
          availableFOCount === 1 &&
          !shouldHideDeliveryPromise && (
            <div
              className={`${styles.deliveryDate} ${styles.dateInfoContainer}`}
            >
              {pincodeLoading || isPriceLoading ? (
                <Shimmer height="16px" width="50%" />
              ) : (
                isValidDeliveryLocation &&
                tatMessage?.length > 0 && (
                  <>
                    {isServiceabilityPincodeOnly && (
                      <DeliveryIcon className={styles.deliveryIcon} />
                    )}

                    <div className={`${styles.deliveryText} captionNormal`}>
                      {tatMessage}
                      {showLogo && (
                        <div className={styles.fyndLogo}>
                          <span>{t("resource.common.with")}</span>
                          <FyndLogoIcon style={{ marginInlineStart: "2px" }} />
                          <span className={styles.fyndText}>Fynd</span>
                        </div>
                      )}
                    </div>
                  </>
                )
              )}
            </div>
          )}
      </div>
      {pincodeErrorMessage && !pincodeLoading && (
        <div className={`captionNormal ${styles.error}`}>
          {translateDynamicLabel(pincodeErrorMessage, t)}
        </div>
      )}
    </div>
  );
}

export default DeliveryInfo;

const DeliveryLocation = ({
  isServiceability = true,
  isServiceabilityPincodeOnly = true,
  selectedLocation = "",
  fpi,
}) => {
  const { t } = useGlobalTranslation("translation");
  const handleButtonClick = () => {
    if (isServiceability) {
      fpi.custom.setValue("isServiceabilityModalOpen", true);
    } else if (!isServiceabilityPincodeOnly) {
      fpi.custom.setValue("isI18ModalOpen", true);
    }
  };

  const fetchDeliveryLocation = () => {
    if (isServiceability) {
      return (
        <>
          <div className={styles.currentLocation}>{selectedLocation}</div>
          <button
            className={styles.servicibilityCta}
            onClick={handleButtonClick}
          >
            CHANGE
          </button>
        </>
      );
    }
    if (!isServiceabilityPincodeOnly) {
      return (
        <span className={styles.deliveryLocation}>
          <span className={styles.deliveryLocationBold}>
            {t("resource.product.delivery_at")}
          </span>
          &nbsp;
          <span
            className={styles.deliveryLocationText}
            onClick={handleButtonClick}
          >
            {selectedLocation}
          </span>
        </span>
      );
    }
    return null;
  };

  return (
    <div
      className={`${styles.locationWrapper} ${
        !selectedLocation ? styles.clickable : ""
      }`}
      onClick={!selectedLocation ? handleButtonClick : undefined}
    >
      <LocationIcon className={styles.locationPin} />
      {selectedLocation ? (
        fetchDeliveryLocation()
      ) : (
        <span className={styles.emptySelectAddress}>
          {t("resource.common.address.select_delivery_location")}
        </span>
      )}
    </div>
  );
};
