import React, { useMemo } from "react";
import { useFPI, useGlobalTranslation } from "fdk-core/utils";
import ProfileDetailsPage from "../page-layouts/profile/profile-details-page";
import Breadcrumb from "../components/breadcrumb/breadcrumb";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import styles from "../styles/canvas-profile.less";

export function Component({ props, blocks, preset, globalConfig }) {
  const fpi = useFPI();
  const { t } = useGlobalTranslation("translation");

  // Destructure props with defaults
  const { title = "Profile Details" } = Object.fromEntries(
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

  const breadcrumbItems = useMemo(
    () => [
      { label: t("resource.common.breadcrumb.home"), link: "/" },
      { label: t("resource.profile.profile"), link: "/profile/details" },
    ],
    [t]
  );

  return (
    <div className={styles.canvasSection}>
      <Breadcrumb breadcrumb={breadcrumbItems} />
      <ProfileDetailsPage
        fpi={fpi}
        title={title}
        typographyStyle={
          Object.keys(typographyStyle).length ? typographyStyle : undefined
        }
      />
    </div>
  );
}

export const settings = {
  label: "Profile Details Form",
  props: [
    {
      type: "text",
      id: "title",
      label: "Section Title",
      default: "Profile Details",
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
