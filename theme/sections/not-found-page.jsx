import React from "react";
import { useFPI, useGlobalTranslation } from "fdk-core/utils";
import { FDKLink } from "fdk-core/components";
import FyButton from "@gofynd/theme-template/components/core/fy-button/fy-button";
import "@gofynd/theme-template/components/core/fy-button/fy-button.css";
import {
  getConfigFromProps,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import PageNotFoundIcon from "../assets/images/not-found.svg";
import styles from "../components/page-not-found/page-not-found.less";

export function Component({ props, blocks, globalConfig, id: sectionId }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");

  const pageConfig = getConfigFromProps(props);

  const heading = pageConfig?.heading || t("resource.common.not_found_error");
  const message = pageConfig?.message || t("resource.common.not_found_message");
  const buttonText =
    pageConfig?.button_text || t("resource.common.return_home");

  const isCustomTypography = props.typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(props.heading_font_size?.value || "24", "heading")
    : undefined;
  const descriptionFontSize = isCustomTypography
    ? getCustomFontSize(
        props.description_font_size?.value || "14",
        "description"
      )
    : undefined;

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
      className={styles.notFoundContainer}
      style={Object.keys(containerStyle).length ? containerStyle : undefined}
    >
      <div className={styles.container}>
        <PageNotFoundIcon />
        <h3 className={`${styles.fontHeader} ${styles.title}`}>{heading}</h3>
        {message && <p className={styles.message}>{message}</p>}
        <FDKLink to="/">
          <FyButton
            className={styles.btnPrimary}
            variant="outlined"
            size="large"
            color="secondary"
            fullWidth={true}
          >
            {buttonText}
          </FyButton>
        </FDKLink>
      </div>
    </div>
  );
}

export default Component;

export const settings = {
  label: "Page Not Found",
  props: [
    {
      type: "text",
      id: "heading",
      label: "Heading",
      default: "Page Not Found",
      info: "Main heading text for the 404 page",
    },
    {
      type: "textarea",
      id: "message",
      label: "Message",
      default: "The page you are looking for does not exist.",
      info: "Description message for the 404 page",
    },
    {
      type: "text",
      id: "button_text",
      label: "Button Text",
      default: "Return to Home",
      info: "Text for the return home button",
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
    {
      type: "text",
      id: "description_font_size",
      label: "Description font size (px)",
      default: "",
      placeholder: "14",
      info: "Only applied when preset is Custom.",
    },
  ],
  blocks: [],
  preset: {
    blocks: [],
  },
};
