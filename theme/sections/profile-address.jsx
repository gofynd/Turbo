import React, { useMemo } from "react";
import { useFPI, useGlobalTranslation } from "fdk-core/utils";
import { useLocation } from "react-router-dom";
import Breadcrumb from "../components/breadcrumb/breadcrumb";
import ProfileAddressPage from "../page-layouts/profile-address/profile-address-page";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import styles from "../page-layouts/profile-address/profile-address-page.less";

export function Component({ props, blocks, preset, globalConfig }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");
  const location = useLocation();

  // Destructure props with defaults (if needed for future customization)
  const { title = "My Addresses" } = Object.fromEntries(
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

  const searchParams = useMemo(
    () => new URLSearchParams(location.search),
    [location.search]
  );
  const isEditMode = searchParams.has("edit");
  const hasAddressId = searchParams.get("address_id");
  let addressCrumbLabel = title;
  if (isEditMode) {
    addressCrumbLabel = hasAddressId
      ? t("resource.common.address.edit_address")
      : t("resource.common.address.add_new_address");
  }

  const breadcrumbItems = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      { label: t("resource.profile.profile"), link: "/profile/details" },
      {
        label: title,
        link: "/profile/address",
      },
      ...(isEditMode ? [{ label: addressCrumbLabel }] : []),
    ],
    [t, isEditMode, addressCrumbLabel, title]
  );

  return (
    <>
      <div className={styles.addressBreadcrumbWrapper}>
        <Breadcrumb breadcrumb={breadcrumbItems} />
      </div>
      <ProfileAddressPage
        fpi={fpi}
        sectionTitle={title}
        typographyStyle={
          Object.keys(typographyStyle).length ? typographyStyle : undefined
        }
      />
    </>
  );
}

export const settings = {
  label: "Profile Addresses",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "My Addresses",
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
