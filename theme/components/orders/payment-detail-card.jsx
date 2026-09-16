import React from "react";
import styles from "./styles/payment-detail-card.less";
import { useGlobalTranslation, useGlobalStore, useFPI } from "fdk-core/utils";
import { translateDynamicLabel, priceFormatCurrencySymbol, formatLocale } from "../../helper/utils";

const toTitleCase = (value = "") =>
  value.toLowerCase().replace(/\b\w/g, (char) => char.toUpperCase());

function PaymentDetailCard({ breakup, paymentInfo }) {
  const { t } = useGlobalTranslation("translation");
  const fpi = useFPI();
  const { language, countryCode } = useGlobalStore(fpi.getters.i18N_DETAILS);
  const locale = language?.locale;
  const totalVal = breakup?.find((item) => item.name === "total") || 0;
  const getPriceFormat = (symbol, price) => {
    return priceFormatCurrencySymbol(
      symbol,
      price,
      formatLocale(locale, countryCode, true),
      null,
      true
    );
  };
  return (
    <div className={`${styles.paymentMode}`}>
      <div className={`${styles.header} ${styles.boldsm}`}>
        {toTitleCase(t("resource.common.payment_mode"))}
      </div>
      <div className={`${styles.info}`}>
        <div className={`${styles.wrapperflex}`}>
          <span className={`${styles.icon}`}>
            <img src={paymentInfo.logo} alt={paymentInfo.display_name} />
          </span>
          <span className={`${styles.desc}`}>
            <span className={`${styles.text} ${styles.regularxs}`}>
              {translateDynamicLabel(paymentInfo.display_name, t)}
            </span>
          </span>
        </div>
        <div className={`${styles.wrapperflex}`}>
          <span className={`${styles.values} ${styles.lightsm}`}>
            {paymentInfo.amount &&
              getPriceFormat(
                "₹",
                Number(paymentInfo.amount.toString().replace(/,/g, ""))
              )}
            {!paymentInfo.amount &&
              totalVal &&
              getPriceFormat(
                totalVal.currency_symbol,
                Number(totalVal.value.toString().replace(/,/g, ""))
              )}
          </span>
        </div>
      </div>
    </div>
  );
}

export default PaymentDetailCard;
