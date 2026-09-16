import React, { useState, useEffect, useRef } from "react";
import clsx from "clsx";
import FyImage from "@gofynd/theme-template/components/core/fy-image/fy-image";
import "@gofynd/theme-template/components/core/fy-image/fy-image.css";
import styles from "../styles/sections/media-with-text.less";
import {
  getProductImgAspectRatio,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import { getMediaLayout } from "../helper/media-layout";
import Hotspot from "../components/hotspot/product-hotspot";
import { FEATURE_PRODUCT_DETAILS } from "../queries/featureProductQuery";
import { useViewport } from "../helper/hooks";
import { BlockRenderer, FDKLink } from "fdk-core/components";
import placeholderDesktop from "../assets/images/placeholder/media-with-text-desktop.jpg";
import placeholderMobile from "../assets/images/placeholder/media-with-text-mobile.jpg";
import { MEDIA_WITH_TEXT_HOTSPOT_PLACEHOLDER_PRODUCT } from "../helper/constant";

export function Component({ props, globalConfig, blocks, fpi }) {
  const isMobile = useViewport(0, 768);
  const [products, setProducts] = useState([]);
  const {
    image_desktop,
    image_mobile,
    banner_link,
    title,
    description,
    button_text,
    align_text_desktop,
    text_alignment,
    text_alignment_mobile,
    padding_top,
    padding_bottom,
    height_mode,
    desktop_height,
    mobile_height,
    desktop_aspect_ratio,
    mobile_aspect_ratio,
    typography_preset,
    heading_font_size,
    description_font_size,
  } = props;
  const descriptionRef = useRef(null);
  const getMobileImage = image_mobile?.value || placeholderMobile;
  const getDesktopImage = image_desktop?.value || placeholderDesktop;

  const getImgSrcSet = () => {
    if (globalConfig?.img_hd) {
      return [
        { breakpoint: { min: 720 } },
        { breakpoint: { max: 719 }, url: getMobileImage },
      ];
    }
    return [
      { breakpoint: { min: 1728 }, width: 2331 },
      { breakpoint: { min: 1512 }, width: 2049 },
      { breakpoint: { min: 1296 }, width: 1768 },
      { breakpoint: { min: 1080 }, width: 1472 },
      { breakpoint: { min: 900 }, width: 1236 },
      { breakpoint: { min: 720 }, width: 1530 },
      { breakpoint: { max: 180 }, width: 450, url: getMobileImage },
      { breakpoint: { max: 360 }, width: 810, url: getMobileImage },
      { breakpoint: { max: 719 }, width: 1170, url: getMobileImage },
    ];
  };

  const originalContent =
    typeof description?.value === "string" ? description.value : "";

  const styleMatches = [
    ...originalContent.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi),
  ];
  const extractedStyles = styleMatches.map((match) => match[1]);

  const scriptMatches = [
    ...originalContent.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/gi),
  ];
  const extractedScripts = scriptMatches.map((match) => match[1]);

  const cleanedContent = originalContent
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, "");

  useEffect(() => {
    const timeout = setTimeout(() => {
      extractedScripts.forEach((scriptContent) => {
        try {
          const script = document.createElement("script");
          script.type = "text/javascript";
          script.textContent = scriptContent;
          descriptionRef.current?.appendChild(script);
        } catch (err) {
          console.error("Script injection failed:", err);
        }
      });
    }, 300);

    return () => clearTimeout(timeout);
  }, [description?.value]);

  const getProductSlugs = () => {
    return (
      blocks?.reduce((acc, block) => {
        const productSlug = block?.props?.product?.value;
        if (productSlug && !acc.includes(productSlug)) {
          acc.push(productSlug);
        }
        return acc;
      }, []) || []
    );
  };

  useEffect(() => {
    const fetchData = async () => {
      const productSlugs = getProductSlugs();
      if (!productSlugs.length) {
        return;
      }
      try {
        const results = await Promise.all(
          productSlugs.map((slug) =>
            fpi
              .executeGQL(
                FEATURE_PRODUCT_DETAILS,
                { slug },
                { skipStoreUpdate: true }
              )
              .then((result) => ({
                uid: result?.data?.product?.uid,
                data: result,
              }))
          )
        );
        // Aggregate only the data field into a single array
        const aggregatedResults = results.map(({ data }) => data);
        setProducts(aggregatedResults);
      } catch (e) {
        console.log(e);
      }
    };
    fetchData();
  }, []);

  const getFormattedProducts = () => {
    return getProductSlugs()?.reduce((acc, slug, index) => {
      acc[slug] = products?.[index]?.data?.product;
      return acc;
    }, {});
  };

  const getHotspots = () => {
    return {
      desktop: blocks?.filter(
        (block) => block?.type && block?.type !== "hotspot_mobile"
      ),
      mobile: blocks?.filter(
        (block) => block?.type && block?.type !== "hotspot_desktop"
      ),
    };
  };

  const mapAlignment = !isMobile
    ? {
        top_start: {
          justifyContent: "unset",
          alignItems: "flex-start",
          textAlign: "start",
        },
        top_center: {
          justifyContent: "unset",
          alignItems: "center",
          textAlign: "center",
        },
        top_end: {
          justifyContent: "unset",
          alignItems: "flex-end",
          textAlign: "end",
        },
        center_center: {
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
        },
        center_start: {
          justifyContent: "center",
          alignItems: "flex-start",
          textAlign: "start",
        },
        center_end: {
          justifyContent: "center",
          alignItems: "flex-end",
          textAlign: "end",
        },
        bottom_start: {
          justifyContent: "flex-end",
          alignItems: "flex-start",
          textAlign: "start",
        },
        bottom_end: {
          justifyContent: "flex-end",
          alignItems: "flex-end",
          textAlign: "end",
        },
        bottom_center: {
          justifyContent: "flex-end",
          alignItems: "center",
          textAlign: "center",
        },
      }
    : {
        center: {
          justifyContent: "center",
          alignItems: "center",
          textAlign: "center",
        },
        left: {
          justifyContent: "center",
          alignItems: "flex-start",
          textAlign: "start",
        },
        right: {
          justifyContent: "center",
          alignItems: "flex-end",
          textAlign: "end",
        },
      };

  const isCustomTypography = typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(heading_font_size?.value || "28", "heading")
    : undefined;
  const descriptionFontSize = isCustomTypography
    ? getCustomFontSize(description_font_size?.value || "14", "description")
    : undefined;

  const dynamicStyles = {
    paddingTop: `${padding_top?.value ?? 16}px`,
    paddingBottom: `${padding_bottom?.value ?? 16}px`,
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(props),
    ...(isCustomTypography &&
      descriptionFontSize && {
        "--section-description-size": descriptionFontSize,
      }),
  };

  const hasHeightConfig =
    height_mode?.value &&
    height_mode.value !== "auto" &&
    (height_mode.value === "aspect_ratio" ||
      height_mode.value === "fixed_height");

  const mediaLayout = hasHeightConfig
    ? getMediaLayout(
        {
          height_mode,
          desktop_height,
          mobile_height,
          desktop_aspect_ratio,
          mobile_aspect_ratio,
        },
        isMobile,
        314 / 229
      )
    : null;

  const mediaWrapperClass = clsx(
    mediaLayout && styles.mediaShell,
    mediaLayout?.isAspectRatio && styles.mediaShellAspect,
    mediaLayout?.isFixedHeight && styles.mediaShellFixedHeight
  );

  return (
    <section
      className={clsx(
        styles.media_text,
        isCustomTypography && headingFontSize && styles.customTypography,
        align_text_desktop?.value && styles["media_text--invert"]
      )}
      style={dynamicStyles}
    >
      <div className={styles["media_text__image-wrapper"]}>
        {mediaLayout ? (
          <div className={mediaWrapperClass} style={mediaLayout.style}>
            <FyImage
              customClass={styles.imageWrapper}
              src={getDesktopImage}
              sources={getImgSrcSet()}
              isFixedAspectRatio={mediaLayout.isAspectRatio}
              aspectRatio={mediaLayout.aspectRatio ?? 314 / 229}
              mobileAspectRatio={mediaLayout.mobileAspectRatio ?? 320 / 467}
              isImageFill={
                mediaLayout.isAspectRatio || mediaLayout.isFixedHeight
              }
              alt={title?.value || "Media banner"}
            />
          </div>
        ) : (
          <FyImage
            customClass={styles.imageWrapper}
            src={getDesktopImage}
            sources={getImgSrcSet()}
            isFixedAspectRatio={false}
            alt={title?.value || "Media banner"}
          />
        )}
        {!isMobile &&
          getHotspots()?.desktop?.map((hotspot, index) => {
            if (hotspot.type !== "hotspot_desktop") {
              return <BlockRenderer key={index} block={hotspot} />;
            }

            return (
              <Hotspot
                className={styles["hotspot--desktop"]}
                key={index}
                hotspot={hotspot}
                product={
                  getFormattedProducts()?.[hotspot?.props?.product?.value] ??
                  MEDIA_WITH_TEXT_HOTSPOT_PLACEHOLDER_PRODUCT
                }
                aspectRatio={getProductImgAspectRatio(globalConfig)}
              />
            );
          })}
        {isMobile &&
          getHotspots()?.mobile?.map((hotspot, index) => {
            if (hotspot.type !== "hotspot_mobile") {
              return <BlockRenderer key={index} block={hotspot} />;
            }

            return (
              <Hotspot
                className={styles["hotspot--mobile"]}
                key={index}
                hotspot={hotspot}
                isMobile={isMobile}
                product={
                  getFormattedProducts()?.[hotspot?.props?.product?.value] ??
                  MEDIA_WITH_TEXT_HOTSPOT_PLACEHOLDER_PRODUCT
                }
                aspectRatio={getProductImgAspectRatio(globalConfig)}
              />
            );
          })}
      </div>
      <div
        className={styles.media_text__info}
        style={
          !isMobile
            ? mapAlignment[text_alignment?.value]
            : mapAlignment[text_alignment_mobile?.value]
        }
      >
        {title?.value && (
          <h2 className={`fx-title ${styles.media_text__heading} fontHeader`}>
            {title?.value}
          </h2>
        )}
        {description?.value && (
          <div
            ref={descriptionRef}
            className={`fx-description ${styles.media_text__description}`}
          >
            {extractedStyles.map((css, index) => (
              <style
                key={`style-${index}`}
                dangerouslySetInnerHTML={{ __html: css }}
              />
            ))}

            <div
              data-testid="html-content"
              dangerouslySetInnerHTML={{ __html: cleanedContent }}
            />
          </div>
        )}
        {button_text?.value && (
          <FDKLink
            className={`fx-button ${styles.media_text__cta} btnSecondary`}
            to={banner_link?.value}
          >
            {button_text?.value}
          </FDKLink>
        )}
      </div>
    </section>
  );
}
export const settings = {
  label: "t:resource.sections.media_with_text.media_with_text",
  props: [
    {
      type: "image_picker",
      id: "image_desktop",
      label: "t:resource.common.desktop_image",
      default: "",
      options: {
        aspect_ratio: "314:229",
        aspect_ratio_strict_check: false,
        maxSize: 3072,
        file_types: ["image/png", "image/jpeg"],
        min_resolution: { width: 1200, height: 875 },
        max_resolution: { width: 3840, height: 2800 },
      },
    },
    {
      type: "image_picker",
      id: "image_mobile",
      label: "t:resource.sections.media_with_text.mobile_image",
      default: "",
      options: {
        aspect_ratio: "320:467",
        aspect_ratio_strict_check: false,
        maxSize: 3072,
        file_types: ["image/png", "image/jpeg"],
        min_resolution: { width: 750, height: 1095 },
        max_resolution: { width: 1170, height: 1708 },
      },
    },
    {
      id: "text_alignment",
      type: "select",
      options: [
        {
          value: "top_start",
          text: "t:resource.sections.media_with_text.top_start",
        },
        {
          value: "top_center",
          text: "t:resource.sections.media_with_text.top_center",
        },
        {
          value: "top_end",
          text: "t:resource.sections.media_with_text.top_end",
        },
        {
          value: "center_center",
          text: "t:resource.sections.media_with_text.center_center",
        },
        {
          value: "center_start",
          text: "t:resource.sections.media_with_text.center_start",
        },
        {
          value: "center_left",
          text: "t:resource.sections.hero_image.center_left",
        },
        {
          value: "center_right",
          text: "t:resource.sections.hero_image.center_right",
        },
        {
          value: "center_end",
          text: "t:resource.sections.media_with_text.center_end",
        },
        {
          value: "bottom_start",
          text: "t:resource.sections.media_with_text.bottom_start",
        },
        {
          value: "bottom_end",
          text: "t:resource.sections.media_with_text.bottom_end",
        },
        {
          value: "bottom_center",
          text: "t:resource.sections.media_with_text.bottom_center",
        },
      ],
      default: "center_start",
      label: "t:resource.common.text_alignment_desktop",
      info: "t:resource.sections.media_with_text.text_align_desktop",
    },
    {
      id: "text_alignment_mobile",
      type: "select",
      options: [
        {
          value: "center",
          text: "t:resource.common.center",
        },
        {
          value: "left",
          text: "t:resource.common.start",
        },
        {
          value: "right",
          text: "t:resource.common.end",
        },
      ],
      default: "left",
      label: "t:resource.common.text_alignment_mobile",
      info: "t:resource.sections.media_with_text.text_align_mobile",
    },
    {
      type: "url",
      id: "banner_link",
      default: "",
      label: "t:resource.common.redirect_link",
    },
    {
      type: "text",
      id: "title",
      default: "",
      label: "t:resource.common.heading",
    },
    {
      id: "description",
      label: "t:resource.common.description",
      type: "code",
      default: "",
      info: "t:resource.sections.raw_html.custom_html_code_editor",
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
      placeholder: "28",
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
    {
      type: "text",
      id: "button_text",
      default: "",
      label: "t:resource.common.button_text",
    },
    {
      type: "checkbox",
      id: "align_text_desktop",
      default: false,
      label: "t:resource.sections.media_with_text.invert_section",
      info: "t:resource.sections.media_with_text.reverse_section_desktop",
    },
    {
      id: "height_mode",
      type: "select",
      label: "t:resource.common.height_mode",
      default: "auto",
      options: [
        { value: "auto", text: "t:resource.common.auto" },
        { value: "fixed_height", text: "t:resource.common.fixed_height" },
        { value: "aspect_ratio", text: "t:resource.common.aspect_ratio" },
      ],
    },
    {
      type: "text",
      id: "desktop_height",
      label: "t:resource.common.desktop_height",
      info: "t:resource.common.desktop_height_info",
    },
    {
      type: "text",
      id: "mobile_height",
      label: "t:resource.common.mobile_height",
      info: "t:resource.common.mobile_height_info",
    },
    {
      type: "text",
      id: "desktop_aspect_ratio",
      label: "t:resource.common.desktop_aspect_ratio",
      info: "t:resource.common.aspect_ratio_help_text",
    },
    {
      type: "text",
      id: "mobile_aspect_ratio",
      label: "t:resource.common.mobile_aspect_ratio",
      info: "t:resource.common.aspect_ratio_help_text",
    },
    {
      type: "range",
      id: "padding_top",
      min: 0,
      max: 100,
      step: 1,
      unit: "px",
      label: "t:resource.sections.categories.top_padding",
      default: 16,
      info: "t:resource.sections.categories.top_padding_for_section",
    },
    {
      type: "range",
      id: "padding_bottom",
      min: 0,
      max: 100,
      step: 1,
      unit: "px",
      label: "t:resource.sections.categories.bottom_padding",
      default: 16,
      info: "t:resource.sections.categories.bottom_padding_for_section",
    },
  ],
  blocks: [
    {
      type: "hotspot_desktop",
      name: "t:resource.common.hotspot_desktop",
      props: [
        {
          type: "range",
          id: "y_position",
          min: 0,
          max: 100,
          step: 1,
          unit: "%",
          label: "t:resource.common.vertical_position",
          default: 50,
        },
        {
          type: "range",
          id: "x_position",
          min: 0,
          max: 100,
          step: 1,
          unit: "%",
          label: "t:resource.common.horizontal_position",
          default: 50,
        },
        {
          type: "product",
          name: "t:resource.common.product",
          id: "product",
          label: "t:resource.common.select_a_product",
          info: "t:resource.common.product_item_display",
        },
      ],
    },
    {
      type: "hotspot_mobile",
      name: "t:resource.common.hotspot_mobile",
      props: [
        {
          type: "range",
          id: "y_position",
          min: 0,
          max: 100,
          step: 1,
          unit: "%",
          label: "t:resource.common.vertical_position",
          default: 50,
        },
        {
          type: "range",
          id: "x_position",
          min: 0,
          max: 100,
          step: 1,
          unit: "%",
          label: "t:resource.common.horizontal_position",
          default: 50,
        },
        {
          type: "product",
          name: "t:resource.common.product",
          id: "product",
          label: "t:resource.common.select_a_product",
          info: "t:resource.common.product_item_display",
        },
      ],
    },
  ],
};
export default Component;
