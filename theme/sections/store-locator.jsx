import React from "react";
import { useFPI } from "fdk-core/utils";
import StoreLocatorPage from "../page-layouts/store-locator/store-locator-page";
import {
  getConfigFromProps,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";

function Component({ props = {} }) {
  const fpi = useFPI();
  const pageConfig = getConfigFromProps(props);
  const isCustomTypography = props.typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(props.heading_font_size?.value || "32", "heading")
    : undefined;
  const descriptionFontSize = isCustomTypography
    ? getCustomFontSize(
        props.description_font_size?.value || "14",
        "description"
      )
    : undefined;

  const typographyStyle = {
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(props),
    ...(isCustomTypography &&
      descriptionFontSize && {
        "--section-description-size": descriptionFontSize,
      }),
  };

  return (
    <StoreLocatorPage
      fpi={fpi}
      {...pageConfig}
      typographyStyle={
        Object.keys(typographyStyle).length ? typographyStyle : undefined
      }
    />
  );
}

export const settings = {
  label: "Store Locator",
  props: [
    {
      type: "text",
      id: "section_title",
      default: "Find a Store Near You",
      label: "Section Title",
    },
    {
      type: "text",
      id: "description",
      default: "Locate your nearest store for in-store shopping & pickup.",
      label: "Description",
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
      placeholder: "14",
      info: "Only applied when preset is Custom.",
    },
  ],
};

export default Component;
