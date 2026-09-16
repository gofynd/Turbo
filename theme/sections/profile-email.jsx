import React, { useCallback, useMemo } from "react";
import { useFPI, useGlobalTranslation } from "fdk-core/utils";
import { useEmail } from "../page-layouts/profile/useEmail";
import { useSnackbar } from "../helper/hooks";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import Breadcrumb from "../components/breadcrumb/breadcrumb";
import EmailPage from "@gofynd/theme-template/pages/profile/email";
import "@gofynd/theme-template/pages/profile/email/email.css";
import styles from "../styles/canvas-profile.less";
import ProfileMyEmailEmpty from "../assets/images/profile-my-email-empty.svg";

export function Component({ props, blocks, preset, globalConfig }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");
  const { showSnackbar } = useSnackbar();

  const {
    sendVerificationLinkToEmail,
    setEmailAsPrimary,
    addEmail,
    deleteEmail,
    updateEmail,
    emails,
  } = useEmail({
    fpi,
  });

  // Destructure props with defaults
  const { title = "Email Address" } = Object.fromEntries(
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

  const handleVerification = useCallback(
    async (email) => {
      try {
        await sendVerificationLinkToEmail(email);
        showSnackbar(
          `${t("resource.profile.verification_link_sent_to")} ${email}`,
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [sendVerificationLinkToEmail, showSnackbar, t]
  );

  const handleSetPrimary = useCallback(
    async (email) => {
      try {
        await setEmailAsPrimary(email);
        showSnackbar(
          `${email} ${t("resource.profile.set_as_primary")}`,
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [setEmailAsPrimary, showSnackbar, t]
  );

  const handleDelete = useCallback(
    async (emailDetails) => {
      try {
        await deleteEmail(emailDetails);
        showSnackbar(
          `${emailDetails?.email} ${t("resource.common.removed_success")}`,
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [deleteEmail, showSnackbar, t]
  );

  const handleAddEmail = useCallback(
    async (email) => {
      try {
        await addEmail(email);
        showSnackbar(
          `${t("resource.profile.set_as_primary")} ${email}`,
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [addEmail, showSnackbar, t]
  );

  const handleUpdateEmail = useCallback(
    async (email) => {
      try {
        await updateEmail(email);
        showSnackbar(
          t("resource.profile.email_updated_successfully"),
          "success"
        );
      } catch (error) {
        showSnackbar(error?.message, "error");
        throw error;
      }
    },
    [updateEmail, showSnackbar, t]
  );

  const emailList = useMemo(
    () =>
      emails?.length === 1 ? emails : emails?.filter((item) => item?.primary),
    [emails]
  );

  const breadcrumbItems = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      { label: t("resource.profile.profile"), link: "/profile/details" },
      { label: t("resource.common.email_address") },
    ],
    [t]
  );

  return (
    <div
      className={styles.canvasSection}
      style={Object.keys(typographyStyle).length ? typographyStyle : undefined}
    >
      <div className={styles.breadcrumbWrapper}>
        <Breadcrumb breadcrumb={breadcrumbItems} />
      </div>
      <h1 className={styles.sectionTitle}>{title}</h1>
      <EmailPage
        sendVerificationLinkToEmail={handleVerification}
        setEmailAsPrimary={handleSetPrimary}
        addEmail={handleAddEmail}
        deleteEmail={handleDelete}
        updateEmail={handleUpdateEmail}
        emails={emailList}
        emptyStateIcon={
          <ProfileMyEmailEmpty className={styles.emptyProfileStateIcon} />
        }
      />
    </div>
  );
}

export const settings = {
  label: "Profile Email",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "Email Address",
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
