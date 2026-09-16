import React from "react";
import { useFPI } from "fdk-core/utils";
import Register from "@gofynd/theme-template/pages/register/register";
import "@gofynd/theme-template/pages/register/register.css";
import AuthContainer from "../page-layouts/auth/auth-container/auth-container";
import useRegister from "../page-layouts/register/useRegister";
import { getConfigFromProps } from "../helper/utils";

function Component({ props }) {
  const fpi = useFPI();
  const registerProps = useRegister({ fpi });
  const pageConfig = getConfigFromProps(props);

  return (
    <AuthContainer
      bannerAlignment={pageConfig?.image_layout}
      bannerImage={pageConfig?.image_banner}
    >
      <Register {...registerProps} pageConfig={pageConfig} />
    </AuthContainer>
  );
}

export const settings = {
  label: "t:resource.common.register",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "Complete Signup",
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
        {
          value: "no_banner",
          text: "t:resource.common.no_banner",
        },
        {
          value: "right_banner",
          text: "t:resource.common.right_banner",
        },
        {
          value: "left_banner",
          text: "t:resource.common.left_banner",
        },
      ],
      default: "no_banner",
      label: "t:resource.common.image_layout",
    },
    {
      type: "image_picker",
      id: "image_banner",
      default: "",
      label: "t:resource.common.image_banner",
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
};

export default Component;
