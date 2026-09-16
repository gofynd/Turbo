import React, { useMemo } from "react";
import useWishlist from "../page-layouts/wishlist/useWishlist";
import Wishlist from "@gofynd/theme-template/pages/wishlist/wishlist";
import "@gofynd/theme-template/pages/wishlist/wishlist.css";
import WishlistShimmer from "../components/shimmer/wishlist-shimmer";
import Breadcrumb from "../components/breadcrumb/breadcrumb";
import { useGlobalTranslation, useFPI } from "fdk-core/utils";
import { getCustomFontSize, getHeadingTypographyStyles } from "../helper/utils";
import styles from "../styles/canvas-profile.less";

export function Component({ props, blocks, preset, globalConfig }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");
  const { loading, ...wishlistProps } = useWishlist({ fpi, globalConfig });

  // Destructure props with defaults
  const { title = "My Wishlist" } = Object.fromEntries(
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
  const { totalCount = 0, ...wishlistData } = wishlistProps;
  const count = Number(totalCount) || 0;
  let countLabel = "";
  if (count === 1) {
    countLabel = `${count} ${t("resource.common.item")}`;
  } else if (count > 1) {
    countLabel = `${count} ${t("resource.common.items")}`;
  }

  const breadcrumbItems = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      { label: t("resource.profile.profile"), link: "/profile/details" },
      { label: t("resource.common.breadcrumb.wishlist") },
    ],
    [t]
  );

  if (loading) {
    return (
      <div
        className={styles.canvasSection}
        style={
          Object.keys(typographyStyle).length ? typographyStyle : undefined
        }
      >
        <div className={styles.breadcrumbWrapper}>
          <Breadcrumb breadcrumb={breadcrumbItems} />
        </div>
        <div className={styles.wishlistTitleContainer}>
          <h1 className={styles.title}>
            <span className={styles.titleText}>{title}</span>
            {countLabel && (
              <span className={styles.titleCount}>{`(${countLabel})`}</span>
            )}
          </h1>
        </div>
        <WishlistShimmer />
      </div>
    );
  }

  return (
    <div
      className={styles.canvasSection}
      style={Object.keys(typographyStyle).length ? typographyStyle : undefined}
    >
      <div className={styles.breadcrumbWrapper}>
        <Breadcrumb breadcrumb={breadcrumbItems} />
      </div>
      <div className={styles.wishlistTitleContainer}>
        <h1 className={styles.title}>
          <span className={styles.titleText}>{title}</span>
          {countLabel && (
            <span className={styles.titleCount}>{`(${countLabel})`}</span>
          )}
        </h1>
      </div>
      <Wishlist showHeader={false} totalCount={totalCount} {...wishlistData} />
    </div>
  );
}

export const settings = {
  label: "Profile Wishlist",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "My Wishlist",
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
