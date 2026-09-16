import React, { useEffect, useState } from "react";

import { FDKLink } from "fdk-core/components";
import Loader from "../components/loader/loader";
import { CollectionsGridShimmer } from "../components/core/skeletons";
import styles from "../styles/collections.less";
import CardList from "../components/card-list/card-list";
import useCollections from "../page-layouts/collections/useCollections";
import {
  detectMobileWidth,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import EmptyState from "../components/empty-state/empty-state";
import InfiniteLoader from "../components/infinite-loader/infinite-loader";
import ScrollToTop from "../components/scroll-to-top/scroll-to-top";
import { COLLECTIONS } from "../queries/collectionsQuery";
import { useFPI, useGlobalTranslation } from "fdk-core/utils";

export function Component({ props = {}, globalConfig = {}, blocks = [] }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");

  const { collections, isLoading, pageData, fetchCollection } =
    useCollections(fpi);

  const { title, description, back_top, img_fill } = Object.fromEntries(
    Object.entries(props).map(([key, obj]) => [key, obj.value])
  );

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

  const [isMobile, setIsMobile] = useState(true);

  useEffect(() => {
    setIsMobile(detectMobileWidth());
  }, []);

  if (isLoading && !collections?.length) {
    return null; // Blank while initial collections load — no shimmer flash
  }

  if (!isLoading && !collections?.length) {
    return <EmptyState title={t("resource.collections.empty_state")} />;
  }

  const showBackToTop = typeof back_top === "boolean" ? back_top : true;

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
      className={`${styles.collections} basePageContainer margin0auto fontBody`}
      style={Object.keys(containerStyle).length ? containerStyle : undefined}
    >
      <div className={`${styles.collections__breadcrumbs} captionNormal`}>
        <span>
          <FDKLink to="/">{t("resource.common.breadcrumb.home")}</FDKLink>
          &nbsp; / &nbsp;
        </span>
        <span className={styles.active}>
          {t("resource.common.breadcrumb.collections")}
        </span>
      </div>
      <div>
        {title && (
          <h1 className={`${styles.collections__title} fontHeader`}>{title}</h1>
        )}
        {description && (
          <div
            className={`${styles.collections__description} ${isMobile ? styles.b2 : styles.b1}`}
          >
            <p>{description}</p>
          </div>
        )}
        <div className={styles.collections__cards}>
          <InfiniteLoader
            isLoading={isLoading}
            infiniteLoaderEnabled={true}
            hasNext={pageData?.has_next}
            loadMore={fetchCollection}
          >
            <CardList
              cardList={collections}
              cardType="COLLECTIONS"
              showOnlyLogo={false}
              isImageFill={img_fill}
              globalConfig={globalConfig}
            />
            {/* Show shimmer cards only when loading more (not initial load) */}
            {isLoading && collections?.length > 0 && (
              <div
                className={`${styles.collections} basePageContainer margin0auto fontBody`}
                style={{ padding: 0, minHeight: "auto" }}
              >
                <CollectionsGridShimmer collectionCount={4} />
              </div>
            )}
          </InfiniteLoader>
        </div>
      </div>
      {showBackToTop && <ScrollToTop />}
    </div>
  );
}

export const settings = {
  label: "t:resource.sections.collections_listing.all_collections",
  props: [
    {
      type: "text",
      id: "title",
      default: "",
      info: "t:resource.sections.collections_listing.heading_info",
      label: "t:resource.common.heading",
    },
    {
      type: "textarea",
      id: "description",
      default: "",
      info: "t:resource.sections.collections_listing.description_info",
      label: "t:resource.common.description",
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
    {
      type: "checkbox",
      id: "back_top",
      label: "t:resource.sections.categories.back_top",
      info: "t:resource.sections.brand_landing.back_to_top_info",
      default: true,
    },
    {
      type: "checkbox",
      id: "img_fill",
      default: true,
      label: "t:resource.common.fit_image_to_container",
      info: "t:resource.common.clip_image_to_fit_container",
    },
  ],
};

Component.serverFetch = async ({ fpi, props }) => {
  try {
    const payload = {
      pageNo: 1,
      pageSize: 20,
    };
    await fpi.executeGQL(COLLECTIONS, payload).then((res) => {
      return res;
    });
  } catch (err) {
    console.log(err);
  }
};

export default Component;
