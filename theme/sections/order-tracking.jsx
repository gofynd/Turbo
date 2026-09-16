import React from "react";
import OrderTrack from "@gofynd/theme-template/pages/order/order-tracking";
import "@gofynd/theme-template/pages/order/order-tracking.css";
import instMob from "../assets/images/inst_mob.png";
import {
  getConfigFromProps,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";

export function Component({ props = {} }) {
  const pageConfig = getConfigFromProps(props);
  const isCustomTypography = pageConfig.typography_preset === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(pageConfig.heading_font_size || "24", "heading")
    : undefined;
  const headingTypographyStyles = {
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(pageConfig),
  };
  const typographyCss = Object.keys(headingTypographyStyles).length
    ? `.order-tracking-section { ${Object.entries(headingTypographyStyles)
        .map(([key, value]) => `${key}: ${value};`)
        .join(" ")} }`
    : "";

  return (
    <OrderTrack
      instMob={instMob}
      title={pageConfig.title}
      inputPlaceholder={pageConfig.input_placeholder}
      trackButtonText={pageConfig.track_button_text || pageConfig.button_text}
      orderHelpText={pageConfig.order_help_text || pageConfig.help_text}
      typographyCss={typographyCss}
    ></OrderTrack>
  );
}
export const settings = {
  label: "Order Tracking",
  props: [
    {
      type: "text",
      id: "title",
      label: "Heading",
      default: "Track Your Shipment",
    },
    {
      type: "text",
      id: "input_placeholder",
      label: "Input placeholder",
      default: "Enter your Order Number",
    },
    {
      type: "text",
      id: "track_button_text",
      label: "Button text",
      default: "CHECK STATUS",
    },
    {
      type: "text",
      id: "order_help_text",
      label: "Order help text",
      default: "Need help finding your order number?",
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
      placeholder: "24",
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
