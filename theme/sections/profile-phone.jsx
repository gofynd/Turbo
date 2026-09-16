import React, { useCallback, useMemo } from "react";
import { useFPI, useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import { usePhone } from "../page-layouts/profile/usePhone";
import { useAccounts, useSnackbar } from "../helper/hooks";
import useInternational from "../components/header/useInternational";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import Breadcrumb from "../components/breadcrumb/breadcrumb";
import PhonePage from "@gofynd/theme-template/pages/profile/phone";
import "@gofynd/theme-template/pages/profile/phone/phone.css";
import styles from "../styles/canvas-profile.less";
import ProfileMyPhoneEmpty from "../assets/images/profile-my-phone-empty.svg";

export function Component({ props, blocks, preset, globalConfig }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");
  const { showSnackbar } = useSnackbar();
  const { setMobileNumberAsPrimary, deleteMobileNumber, phoneNumbers } =
    usePhone({ fpi });
  const { sendOtpMobile, verifyMobileOtp, resendOtp } = useAccounts({ fpi });
  const { countryDetails } = useInternational({ fpi });

  // Destructure props with defaults
  const { title = "Phone Number" } = Object.fromEntries(
    Object.entries(props || {}).map(([key, obj]) => [key, obj?.value])
  );
  const isCustomTypography = props.typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(props.heading_font_size?.value || "16", "heading")
    : undefined;
  const typographyStyle = {
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(props),
  };

  const handleSetPrimary = useCallback(
    async (phoneDetails) => {
      try {
        await setMobileNumberAsPrimary(phoneDetails);
        showSnackbar(
          `${phoneDetails?.phone} ${t("resource.profile.set_as_primary")}`,
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [setMobileNumberAsPrimary, showSnackbar, t]
  );

  const handleDelete = useCallback(
    async (phoneDetails) => {
      try {
        await deleteMobileNumber(phoneDetails);
        showSnackbar(
          `${phoneDetails?.phone} ${t("resource.common.removed_success")}`,
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [deleteMobileNumber, showSnackbar, t]
  );

  const handleSendOtp = useCallback(
    async (phoneDetails) => {
      try {
        const data = await sendOtpMobile(phoneDetails);
        showSnackbar(
          `${t("resource.profile.otp_sent_mobile")} ${phoneDetails?.mobile}`,
          "success"
        );
        return data;
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [sendOtpMobile, showSnackbar, t]
  );

  const handleVerifyOtp = useCallback(
    async (otpDetails) => {
      try {
        await verifyMobileOtp(otpDetails);
        showSnackbar(t("resource.profile.phone_number_verified"), "success");
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [verifyMobileOtp, showSnackbar, t]
  );

  const handleResendOtp = useCallback(
    async (phoneDetails) => {
      try {
        const data = await resendOtp(phoneDetails);
        showSnackbar(
          `${t("resource.profile.otp_sent_mobile")} ${phoneDetails?.mobile}`,
          "success"
        );
        return data;
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [resendOtp, showSnackbar, t]
  );

  const phoneList = useMemo(
    () =>
      phoneNumbers?.length === 1
        ? phoneNumbers
        : phoneNumbers?.filter((item) => item?.primary),
    [phoneNumbers]
  );

  const breadcrumbItems = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      { label: t("resource.profile.profile"), link: "/profile/details" },
      { label: t("resource.common.phone_number") },
    ],
    [t]
  );

  return (
    <div
      className={styles.canvasSection}
      style={Object.keys(typographyStyle).length ? typographyStyle : undefined}
    >
      <Breadcrumb breadcrumb={breadcrumbItems} />
      <h1 className={styles.sectionTitle}>{title}</h1>
      <PhonePage
        setMobileNumberAsPrimary={handleSetPrimary}
        deleteMobileNumber={handleDelete}
        phoneNumbers={phoneList}
        sendOtpMobile={handleSendOtp}
        verifyMobileOtp={handleVerifyOtp}
        resendOtp={handleResendOtp}
        countryCode={countryDetails?.phone_code?.replace("+", "")}
        emptyStateIcon={
          <ProfileMyPhoneEmpty className={styles.emptyProfileStateIcon} />
        }
      />
    </div>
  );
}

export const settings = {
  label: "Profile Phone",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "Phone Number",
    },
    {
      id: "typography_preset",
      type: "select",
      default: "default",
      label: "Typography preset",
      options: [
        { value: "default", text: "Default" },
        { value: "custom", text: "Custom" },
      ],
    },
    {
      type: "text",
      id: "heading_font_size",
      label: "Heading font size (px)",
      default: "",
      placeholder: "16",
      info: "Only applied when preset is Custom.",
    },
    {
      id: "heading_font_weight",
      type: "select",
      default: "default",
      label: "Heading Font Weight",
      options: [
        { value: "default", text: "Default" },
        { value: "400", text: "400 - Regular" },
        { value: "500", text: "500 - Medium" },
        { value: "600", text: "600 - Semi Bold" },
        { value: "700", text: "700 - Bold" },
        { value: "800", text: "800 - Extra Bold" },
      ],
    },
    {
      id: "heading_text_transform",
      type: "select",
      default: "default",
      label: "Heading Text Transform",
      options: [
        { value: "default", text: "Default" },
        { value: "uppercase", text: "Uppercase" },
        { value: "lowercase", text: "Lowercase" },
        { value: "capitalize", text: "Capitalize" },
      ],
    },
  ],
};

export default Component;
