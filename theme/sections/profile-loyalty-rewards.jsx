import React, { useMemo } from "react";
import { useGlobalTranslation } from "fdk-core/utils";
import Breadcrumb from "../components/breadcrumb/breadcrumb";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import styles from "../styles/canvas-profile.less";
import ProfileLoyaltyPointsEmpty from "../assets/images/profile-loyalty-points-empty.svg";

export function Component({ props, globalConfig }) {
  const { t } = useGlobalTranslation("translation");

  const { title = "My Loyalty Points" } = Object.fromEntries(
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
  const loyaltyPointsLabel =
    globalConfig?.loyalty_points_label || "My Loyalty Points";
  const loyaltyNotConfiguredMessage = `${loyaltyPointsLabel} is not configured.`;
  const breadcrumbItems = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      { label: t("resource.profile.profile"), link: "/profile/details" },
      { label: title },
    ],
    [t, title]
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
      <div
        className={`${styles.emptyProfileState} loyalty-rewards-empty-state`}
      >
        <ProfileLoyaltyPointsEmpty className={styles.emptyProfileStateIcon} />
        <div>{loyaltyNotConfiguredMessage}</div>
      </div>
    </div>
  );
}

export const settings = {
  label: "Profile Loyalty Rewards",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "My Loyalty Rewards",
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
