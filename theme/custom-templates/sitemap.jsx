import React from "react";

import SiteMap from "../components/site-map/site-map";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import { tranformCategoriesData } from "../page-layouts/site-map/useSiteMap";
import {
  BLOGS,
  CATEGORIES_LISTING,
  COLLECTIONS,
  PRODUCTS,
} from "../queries/siteMapQuery";

export function SiteMapCustom({ props = {} }) {
  const isCustomTypography = props.typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(props.heading_font_size?.value || "32", "heading")
    : undefined;
  const typographyStyle = {
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(props),
  };

  return (
    <>
      <SiteMap
        props={props}
        typographyStyle={
          Object.keys(typographyStyle).length ? typographyStyle : undefined
        }
      />
    </>
  );
}

export const settings = {
  label: "Site Map",
  props: [
    {
      type: "text",
      id: "sitemap_text",
      default: "Sitemap",
      label: "Section Title",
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
  ],
};

SiteMapCustom.serverFetch = async ({ fpi }) => {
  const [categoryRes, productRes, blogRes, collectionRes] = await Promise.all([
    fpi.executeGQL(CATEGORIES_LISTING, {}),
    fpi.executeGQL(PRODUCTS, {}),
    fpi.executeGQL(BLOGS, {}),
    fpi.executeGQL(COLLECTIONS, {}),
  ]);
  const categoriesList = tranformCategoriesData(
    categoryRes?.data?.categories?.data
  );
  const productData = productRes?.data?.products?.items || [];
  const blogData = blogRes?.data?.applicationContent?.blogs?.items || [];
  const collectionData = collectionRes?.data?.collections?.items || [];
  fpi.custom.setValue("siteMapSectionData", {
    categoryRes: categoriesList,
    productRes: productData,
    blogRes: blogData,
    collectionRes: collectionData,
  });
};

export default SiteMapCustom;
