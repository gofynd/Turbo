import React from "react";
import { useFPI } from "fdk-core/utils";
import AuthContainer from "../page-layouts/auth/auth-container/auth-container";
import ForgetPasswordPage from "../page-layouts/forgot-password/forget-password-page";
import { getConfigFromProps } from "../helper/utils";

export function Component({ props }) {
  const fpi = useFPI();
  const pageConfig = getConfigFromProps(props);

  return (
    <AuthContainer
      bannerImage={pageConfig?.image_banner}
      bannerAlignment={pageConfig?.image_layout}
    >
      <ForgetPasswordPage fpi={fpi} pageConfig={pageConfig} />
    </AuthContainer>
  );
}

export default Component;

export const settings = {
  label: "Forgot Password",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "Reset Your Password",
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
      id: "image_layout",
      type: "select",
      options: [
        { value: "no_banner", text: "No Banner" },
        { value: "right_banner", text: "Right Banner" },
        { value: "left_banner", text: "Left Banner" },
      ],
      default: "no_banner",
      label: "Image Layout",
    },
    {
      type: "image_picker",
      id: "image_banner",
      default: "",
      label: "Banner Image",
      options: {
        aspect_ratio: "3:4",
        aspect_ratio_strict_check: false,
        maxSize: 3072,
        file_types: ["image/png", "image/jpeg"],
        min_resolution: { width: 900, height: 1200 },
        max_resolution: { width: 1500, height: 2000 },
      },
    },
  ],
  blocks: [],
  preset: {},
};
