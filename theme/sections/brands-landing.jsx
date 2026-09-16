import React, { useState, useEffect } from "react";
import { FDKLink } from "fdk-core/components";
import { useFPI, useGlobalTranslation } from "fdk-core/utils";
import styles from "../styles/brands.less";
import useBrandListing from "../page-layouts/brands/useBrandListing";
import CardList from "../components/card-list/card-list";
import InfiniteLoader from "../components/infinite-loader/infinite-loader";
import ScrollToTop from "../components/scroll-to-top/scroll-to-top";
import {
  getConfigFromProps,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import EmptyState from "../components/empty-state/empty-state";
import {
  BrandsGridShimmer,
  BrandsPageShimmer,
} from "../components/core/skeletons";
import { BRAND_LISTING } from "../queries/brandsQuery";

export function Component({ props }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");

  const { brands, isLoading, pageData, fetchBrands, globalConfig } =
    useBrandListing(fpi);

  const pageConfig = getConfigFromProps(props);

  const { title, description, infinite_scroll, logo_only, back_top, img_fill } =
    pageConfig ?? {};

  const isCustomTypography = props.typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(props.heading_font_size?.value || "32", "heading")
    : undefined;
  const descriptionFontSize = isCustomTypography
    ? getCustomFontSize(
        props.description_font_size?.value || "12",
        "description"
      )
    : undefined;

  const showShimmer = props?.show_shimmer?.value ?? true;

  useEffect(() => {
    fpi.custom.setValue("brandsShowShimmer", showShimmer);
  }, [showShimmer]);

  if (!isLoading && Boolean(brands) && !brands?.length) {
    return <EmptyState title={t("resource.brand.no_brand_found")} />;
  }

  if (isLoading && !brands?.length) {
    if (showShimmer) {
      return (
        <div className="basePageContainer margin0auto">
          <BrandsPageShimmer brandCount={12} />
        </div>
      );
    }
    return null;
  }

  const containerStyle = {
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(props),
    ...(isCustomTypography &&
      descriptionFontSize && {
        "--section-description-size": descriptionFontSize,
      }),
  };

  return (
    <div
      className={`${styles.brands} basePageContainer margin0auto fontBody`}
      style={Object.keys(containerStyle).length ? containerStyle : undefined}
    >
      <div className={`${styles.brands__breadcrumbs} captionNormal`}>
        <span>
          <FDKLink to="/">{t("resource.common.breadcrumb.home")}</FDKLink>&nbsp;
          / &nbsp;
        </span>
        <span className={styles.active}>
          {t("resource.common.breadcrumb.brands")}
        </span>
      </div>
      <div>
        {title && (
          <h1 className={`${styles.brands__title} fontHeader`}>{title}</h1>
        )}
        {description && (
          <div className={styles.brands__description}>
            <p>{description}</p>
          </div>
        )}
        <div className={styles.brands__cards}>
          <InfiniteLoader
            isLoading={isLoading}
            infiniteLoaderEnabled={infinite_scroll}
            hasNext={pageData?.has_next}
            loadMore={fetchBrands}
          >
            <CardList
              cardList={brands || []}
              cardType="BRANDS"
              showOnlyLogo={!!logo_only}
              globalConfig={globalConfig}
              isImageFill={img_fill}
            />
            {/* Show shimmer when loading more */}
            {isLoading && brands?.length > 0 && (
              <div style={{ marginTop: "16px" }}>
                <BrandsGridShimmer brandCount={4} />
              </div>
            )}
          </InfiniteLoader>
          {pageData?.has_next && !infinite_scroll && (
            <div className={`${styles.viewMoreBtnWrapper} flex-center`}>
              <button
                onClick={() => fetchBrands()}
                className={`${styles.viewMoreBtn} btn-secondary`}
              >
                {t("resource.facets.view_more")}
              </button>
            </div>
          )}
        </div>
      </div>
      {!!back_top && <ScrollToTop />}
    </div>
  );
}

export const settings = {
  label: "t:resource.sections.brand_landing.brands_landing",
  props: [
    {
      type: "checkbox",
      id: "infinite_scroll",
      label: "t:resource.common.infinity_scroll",
      default: true,
      info: "t:resource.common.infinite_scroll_info",
    },
    {
      type: "checkbox",
      id: "back_top",
      label: "t:resource.common.back_to_top",
      default: true,
      info: "t:resource.sections.brand_landing.back_to_top_info",
    },
    {
      type: "checkbox",
      id: "logo_only",
      default: false,
      label: "t:resource.sections.brand_listing.only_logo",
      info: "t:resource.sections.brand_landing.only_logo_info",
    },
    {
      type: "checkbox",
      id: "img_fill",
      default: true,
      label: "t:resource.common.fit_image_to_container",
      info: "t:resource.common.clip_image_to_fit_container",
    },
    {
      type: "checkbox",
      id: "show_shimmer",
      label: "t:resource.common.show_shimmer",
      info: "t:resource.common.show_shimmer_info",
      default: true,
    },
    {
      type: "text",
      id: "title",
      default: "",
      label: "t:resource.common.heading",
      info: "t:resource.sections.brand_landing.heading_info",
    },
    {
      type: "textarea",
      id: "description",
      default: "",
      label: "t:resource.common.description",
      info: "t:resource.sections.brand_landing.description_info",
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
      placeholder: "32",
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
    {
      type: "text",
      id: "description_font_size",
      label: "Description font size (px)",
      default: "",
      placeholder: "12",
      info: "Only applied when preset is Custom.",
    },
  ],
};

Component.serverFetch = async ({ fpi, props }) => {
  fpi.custom.setValue("brandsShowShimmer", props?.show_shimmer?.value ?? true);
  try {
    const values = {
      pageNo: 1,
      pageSize: 12,
    };
    await fpi.executeGQL(BRAND_LISTING, values).then((res) => {
      return res;
    });
  } catch (error) {
    // serverFetch errors are non-fatal
  }
};

export default Component;
