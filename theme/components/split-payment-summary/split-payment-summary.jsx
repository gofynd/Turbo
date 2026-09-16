import React from "react";

import styles from "./split-payment-summary.less";

const COMPLETE_STATUS = "complete";
const ONGOING_STATUS = "ongoing";
const PENDING_STATUS = "pending";

function hasOwnProperty(value, key) {
  return Object.prototype.hasOwnProperty.call(value || {}, key);
}

function getNormalizedStatus(status) {
  const normalizedStatus = String(status || "").toLowerCase();

  if (
    ["complete", "completed", "done", "paid", "success"].includes(
      normalizedStatus
    )
  ) {
    return COMPLETE_STATUS;
  }

  if (
    ["active", "current", "in_progress", "ongoing"].includes(normalizedStatus)
  ) {
    return ONGOING_STATUS;
  }

  return PENDING_STATUS;
}

function getAmountLabel(amount, amountPrefix) {
  const trimmedAmount = String(amount || "").trim();

  if (!trimmedAmount) {
    return "";
  }

  const normalizedAmount = trimmedAmount.startsWith(amountPrefix)
    ? trimmedAmount.slice(amountPrefix.length).trim()
    : trimmedAmount;
  const numericAmount = normalizedAmount.replace(/,/g, "");

  if (/^\d+(\.\d+)?$/.test(numericAmount)) {
    return `${amountPrefix}${Number(numericAmount).toLocaleString("en-IN", {
      maximumFractionDigits: 2,
    })}`;
  }

  return trimmedAmount.startsWith(amountPrefix)
    ? trimmedAmount
    : `${amountPrefix}${trimmedAmount}`;
}

function getPaymentAmount(amount, config) {
  const trimmedAmount = String(amount || "").trim();

  if (trimmedAmount) {
    return amount;
  }

  if (hasOwnProperty(config, "defaultAmount")) {
    return config.defaultAmount;
  }

  if (hasOwnProperty(config, "amount")) {
    return config.amount;
  }

  return "";
}

function getSplitCount(config, payments) {
  const configuredCount =
    config?.splitCount || config?.availableSplits || config?.count;
  const splitCount = Number(configuredCount || 0);

  return Math.max(payments?.length || 0, splitCount);
}

function getPaymentStatus(payment, index, config) {
  if (payment?.status) {
    return getNormalizedStatus(payment.status);
  }

  const activePaymentIndex = Number(
    config?.activePaymentIndex ??
      config?.currentPaymentIndex ??
      config?.completedSplitCount ??
      0
  );

  if (index < activePaymentIndex) {
    return COMPLETE_STATUS;
  }

  if (index === activePaymentIndex) {
    return ONGOING_STATUS;
  }

  return PENDING_STATUS;
}

function getGeneratedPayment(amount, config, amountPrefix, index) {
  const amountLabel = getAmountLabel(
    getPaymentAmount(amount, config),
    amountPrefix
  );
  const status = getPaymentStatus(null, index, config);
  const shouldShowAmount =
    amountLabel && [COMPLETE_STATUS, ONGOING_STATUS].includes(status);

  return {
    amount: shouldShowAmount ? amountLabel : "",
    method:
      status === COMPLETE_STATUS ? config?.completedPaymentMethod || "" : "",
    status,
    statusLabel: config?.ongoingLabel || "Ongoing",
    title: `Payment ${index + 1}`,
  };
}

function getGeneratedPayments(amount, config, amountPrefix) {
  const count = getSplitCount(config);

  return Array.from({ length: count }, (_, index) =>
    getGeneratedPayment(amount, config, amountPrefix, index)
  );
}

function getConfiguredPayments(config, payments) {
  if (Array.isArray(payments)) {
    return payments;
  }

  if (Array.isArray(config?.payments)) {
    return config.payments;
  }

  if (Array.isArray(config?.summaryPayments)) {
    return config.summaryPayments;
  }

  return [];
}

function getNormalizedPayments({ amount, config, payments }) {
  const amountPrefix = config?.amountPrefix || "₹";
  const configuredPayments = getConfiguredPayments(config, payments);
  const currentPaymentAmount = getAmountLabel(
    getPaymentAmount(amount, config),
    amountPrefix
  );

  if (configuredPayments.length) {
    const count = getSplitCount(config, configuredPayments);

    return Array.from({ length: count }, (_, index) => {
      const payment = configuredPayments[index] || {};
      const fallbackPayment = getGeneratedPayment(
        amount,
        config,
        amountPrefix,
        index
      );
      const status = getPaymentStatus(payment, index, config);
      let paymentAmount = fallbackPayment.amount;

      if (hasOwnProperty(payment, "amount")) {
        paymentAmount = getAmountLabel(payment.amount, amountPrefix);
      }

      if (
        status === ONGOING_STATUS &&
        currentPaymentAmount &&
        !hasOwnProperty(payment, "amount")
      ) {
        paymentAmount = currentPaymentAmount;
      }

      return {
        amount: paymentAmount,
        method: hasOwnProperty(payment, "method")
          ? payment.method
          : fallbackPayment.method,
        status,
        statusLabel: payment?.statusLabel || fallbackPayment.statusLabel,
        title: payment?.title || fallbackPayment.title,
      };
    });
  }

  return getGeneratedPayments(amount, config, amountPrefix);
}

function PaymentStatusIcon({ status }) {
  if (status === COMPLETE_STATUS) {
    return (
      <span className={styles.splitPaymentSummaryCompleteIcon}>
        <span />
      </span>
    );
  }

  if (status === ONGOING_STATUS) {
    return (
      <span className={styles.splitPaymentSummaryOngoingIcon}>
        <span />
        <span />
        <span />
      </span>
    );
  }

  return <span className={styles.splitPaymentSummaryPendingMarker} />;
}

function SplitPaymentSummary({ amount, config, payments }) {
  if (!config?.enabled) {
    return null;
  }

  const paymentItems = getNormalizedPayments({ amount, config, payments });

  if (!paymentItems.length) {
    return null;
  }

  return (
    <div className={styles.splitPaymentSummary}>
      <div className={styles.splitPaymentSummarySteps}>
        {paymentItems.map((payment, index) => {
          const isPending = payment.status === PENDING_STATUS;
          const shouldShowStatusTag = payment.status === ONGOING_STATUS;
          const nextPayment = paymentItems[index + 1];

          return (
            <div
              className={styles.splitPaymentSummaryStep}
              data-next-status={nextPayment?.status || ""}
              data-status={payment.status}
              key={`${payment.title}-${payment.status}-${index}`}
            >
              <div className={styles.splitPaymentSummaryDetails}>
                <div className={styles.splitPaymentSummaryIconCell}>
                  <PaymentStatusIcon status={payment.status} />
                </div>
                <div className={styles.splitPaymentSummaryContent}>
                  <div
                    className={`${styles.splitPaymentSummaryTitle} ${
                      isPending ? styles.splitPaymentSummaryPendingTitle : ""
                    }`}
                  >
                    {payment.title}
                  </div>
                  {payment.method && (
                    <div className={styles.splitPaymentSummaryMethod}>
                      {payment.method}
                    </div>
                  )}
                  {shouldShowStatusTag && (
                    <div className={styles.splitPaymentSummaryTag}>
                      {payment.statusLabel}
                    </div>
                  )}
                </div>
              </div>
              {payment.amount && (
                <div className={styles.splitPaymentSummaryAmount}>
                  {payment.amount}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

export default SplitPaymentSummary;
