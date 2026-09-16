import React, { useEffect, useState } from "react";
import Timer from "../../assets/images/timer-count-down.svg";

const noop = () => {};

function getSecondsFromExpiry(expiresAt) {
  if (!expiresAt) return null;

  const expiryTime = new Date(expiresAt).getTime();
  if (Number.isNaN(expiryTime)) return null;

  return Math.max(Math.ceil((expiryTime - Date.now()) / 1000), 0);
}

function getSecondsFromTimeout(timeout) {
  if (timeout === undefined || timeout === null) return null;

  const timeoutSeconds = Number(timeout);
  return Number.isFinite(timeoutSeconds)
    ? Math.max(Math.floor(timeoutSeconds), 0)
    : null;
}

function getInitialSeconds(paymentLinkData, expiresAt) {
  const expirySeconds = getSecondsFromExpiry(expiresAt);

  if (expirySeconds !== null) {
    return expirySeconds;
  }

  return getSecondsFromTimeout(paymentLinkData?.polling_timeout);
}

function CountDown({
  paymentLinkData,
  customClassName,
  setLinkExpired = noop,
  expiresAt,
  hideIcon = false,
  inline = false,
}) {
  const [secondsLeft, setSecondsLeft] = useState(() =>
    getInitialSeconds(paymentLinkData, expiresAt)
  );

  useEffect(() => {
    setSecondsLeft(getInitialSeconds(paymentLinkData, expiresAt));
  }, [expiresAt, paymentLinkData?.polling_timeout]);

  useEffect(() => {
    if (secondsLeft === null) return;

    if (secondsLeft <= 0) {
      setLinkExpired(true);
      return;
    }

    const interval = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev === null) return null;

        const nextSeconds =
          expiresAt && prev !== null
            ? getSecondsFromExpiry(expiresAt)
            : prev - 1;

        if (nextSeconds <= 0) {
          clearInterval(interval);
          setLinkExpired(true);
          return 0;
        }

        return nextSeconds;
      });
    }, 1000);

    return () => clearInterval(interval);
  }, [expiresAt, secondsLeft !== null, setLinkExpired]);

  const formatTime = (secs) => {
    const minutes = Math.floor(secs / 60);
    const seconds = secs % 60;
    return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
  };

  const Container = inline ? "span" : "div";
  const TimerWrapper = inline ? "span" : "div";

  return (
    <Container>
      {secondsLeft !== null && (
        <TimerWrapper className={customClassName}>
          {!hideIcon && <Timer />}
          <span>{formatTime(secondsLeft)}</span>
        </TimerWrapper>
      )}
    </Container>
  );
}
export default React.memo(CountDown);
