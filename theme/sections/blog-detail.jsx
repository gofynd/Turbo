import React, { useCallback, useMemo } from "react";
import BlogPage from "@gofynd/theme-template/components/blog-page/blog-page";
import "@gofynd/theme-template/components/blog-page/blog-page.css";
import useBlogDetails from "../page-layouts/blog/useBlogDetails";
import EmptyState from "../components/empty-state/empty-state";
import { useGlobalStore, useGlobalTranslation } from "fdk-core/utils";
import SocailMedia from "../components/socail-media/socail-media";
import { useLocation } from "react-router-dom";
import {
  sanitizeHTMLTag,
  isRunningOnClient,
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";
import { useThemeConfig } from "../helper/hooks";
import { getHelmet } from "../providers/global-provider";
import "../styles/blog-details.global.less";

function decodeHTMLEntities(html) {
  if (!html || !isRunningOnClient()) return html;
  try {
    const el = document.createElement("textarea");
    el.innerHTML = html;
    return el.value;
  } catch {
    return html;
  }
}

export function Component({ fpi, props }) {
  const {
    blogDetails: rawBlogDetails,
    sliderProps,
    footerProps,
    contactInfo,
    getBlog,
    isBlogDetailsLoading,
    isBlogNotFound,
  } = useBlogDetails({ fpi, props });
  const blogDetails = useMemo(() => {
    if (!rawBlogDetails?.content) return rawBlogDetails;
    return {
      ...rawBlogDetails,
      content: rawBlogDetails.content.map((item) =>
        item.type === "html"
          ? { ...item, value: decodeHTMLEntities(item.value) }
          : item
      ),
    };
  }, [rawBlogDetails]);

  const { t } = useGlobalTranslation("translation");
  const configuration = useGlobalStore(fpi.getters.CONFIGURATION);
  const { globalConfig } = useThemeConfig({ fpi });
  const location = useLocation();
  const isCustomTypography = props.typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(props.heading_font_size?.value || "38", "heading")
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

  const brandName = sanitizeHTMLTag(
    globalConfig?.brand_name ||
      globalConfig?.site_name ||
      configuration?.application?.name ||
      configuration?.app?.name ||
      configuration?.application?.meta?.name
  );

  const domainUrl = useMemo(() => {
    const domain =
      configuration?.application?.domains?.find((d) => d.is_primary)?.name ||
      "";
    const sanitizedDomain = sanitizeHTMLTag(domain);

    if (sanitizedDomain) {
      return /^https?:\/\//i.test(sanitizedDomain)
        ? sanitizedDomain
        : `https://${sanitizedDomain}`;
    }

    if (isRunningOnClient()) {
      return window.location.origin;
    }

    return "";
  }, [configuration?.application?.domains]);

  const absoluteUrl = useCallback(
    (url = "") => {
      if (!url) return "";
      const sanitizedUrl = sanitizeHTMLTag(url);
      if (/^https?:\/\//i.test(sanitizedUrl)) return sanitizedUrl;
      if (!domainUrl) return sanitizedUrl;
      const normalizedPath = sanitizedUrl.startsWith("/")
        ? sanitizedUrl
        : `/${sanitizedUrl}`;
      return `${domainUrl}${normalizedPath}`;
    },
    [domainUrl]
  );

  const pageTitle = useMemo(() => {
    const rawTitle = sanitizeHTMLTag(
      blogDetails?.seo?.title || blogDetails?.title
    );
    if (rawTitle && brandName) return `${rawTitle} | ${brandName}`;
    return rawTitle || brandName || "";
  }, [blogDetails?.seo?.title, blogDetails?.title, brandName]);

  const canonicalUrl = useMemo(() => {
    const preferredPath =
      blogDetails?.seo?.canonical_url ||
      location?.pathname ||
      (blogDetails?.slug ? `/blog/${blogDetails.slug}` : "slug");
    return absoluteUrl(preferredPath);
  }, [
    absoluteUrl,
    blogDetails?.seo?.canonical_url,
    blogDetails?.slug,
    location?.pathname,
  ]);

  const pageUrl = canonicalUrl || absoluteUrl(location?.pathname);

  const cleanHTML = (s) =>
    s?.replace(/<style[^>]*>[\s\S]*?<\/style>/gi, "")?.replace(/<[^>]*>/g, "");

  const description = useMemo(() => {
    const value = sanitizeHTMLTag(
      blogDetails?.seo?.description ||
        blogDetails?.summary ||
        cleanHTML(blogDetails?.content?.[0]?.value) ||
        ""
    );
    return value.replace(/\s+/g, " ").trim();
  }, [blogDetails?.seo?.description, blogDetails?.summary]);

  const socialImage = useMemo(() => {
    const rawImage =
      blogDetails?.feature_image?.secure_url ||
      blogDetails?.seo?.image ||
      sliderProps?.fallback_image ||
      configuration?.application?.logo?.secure_url ||
      "";
    return absoluteUrl(rawImage);
  }, [
    absoluteUrl,
    blogDetails?.feature_image?.secure_url,
    blogDetails?.seo?.image,
    configuration?.application?.logo?.secure_url,
    sliderProps?.fallback_image,
  ]);

  return (
    <>
      {getHelmet({
        title: pageTitle,
        description,
        image: socialImage,
        canonicalUrl,
        url: pageUrl,
        siteName: brandName,
        ogType: "article",
      })}
      {isBlogNotFound ? (
        <EmptyState title={t("resource.blog.no_blog_found")} />
      ) : (
        <div className="blog-detail-section">
          <BlogPage
            contactInfo={contactInfo}
            blogDetails={blogDetails}
            sliderProps={sliderProps}
            footerProps={footerProps}
            getBlog={getBlog}
            isBlogDetailsLoading={isBlogDetailsLoading}
            SocailMedia={SocailMedia}
            typographyStyle={
              Object.keys(typographyStyle).length ? typographyStyle : undefined
            }
          ></BlogPage>
        </div>
      )}
    </>
  );
}

export const settings = {
  label: "Blog Details",
  props: [
    {
      type: "image_picker",
      id: "image",
      label: "t:resource.common.image",
      default: "",
      options: {
        aspect_ratio: "3:2",
        aspect_ratio_strict_check: false,
        maxSize: 2048,
        file_types: ["image/png", "image/jpeg"],
        min_resolution: { width: 1200, height: 800 },
        max_resolution: { width: 3840, height: 2560 },
      },
    },
    {
      type: "checkbox",
      id: "show_recent_blog",
      label: "t:resource.sections.blog.show_recently_published",
      default: true,
      info: "t:resource.sections.blog.recently_published_info",
    },
    {
      id: "recent_blogs",
      type: "blog-list",
      default: "",
      label: "t:resource.sections.blog.recently_published_blogs",
      info: "",
    },
    {
      type: "checkbox",
      id: "show_top_blog",
      label: "t:resource.sections.blog.show_top_viewed",
      default: true,
      info: "t:resource.sections.blog.top_viewed_info",
    },
    {
      id: "top_blogs",
      type: "blog-list",
      default: "",
      label: "t:resource.sections.blog.top_viewed_blogs",
      info: "",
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
      placeholder: "38",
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
      id: "title",
      type: "text",
      value: "The Unparalleled Shopping Experience",
      default: "t:resource.default_values.the_unparalleled_shopping_experience",
      label: "t:resource.common.heading",
    },
    {
      id: "description",
      type: "text",
      value:
        "Everything you need for that ultimate stylish wardrobe, Fynd has got it!",
      default: "t:resource.default_values.blog_description",
      label: "t:resource.common.description",
    },
    {
      type: "text",
      id: "button_text",
      value: "Shop Now",
      default: "t:resource.default_values.shop_now",
      label: "t:resource.sections.blog.button_label",
    },
    {
      type: "url",
      id: "button_link",
      default: "",
      label: "t:resource.common.redirect_link",
    },
    {
      type: "image_picker",
      id: "fallback_image",
      label: "t:resource.sections.blog.fallback_image",
      default: "",
      options: {
        aspect_ratio: "3:2",
        aspect_ratio_strict_check: false,
        maxSize: 2048,
        file_types: ["image/png", "image/jpeg"],
        min_resolution: { width: 1200, height: 800 },
        max_resolution: { width: 3840, height: 2560 },
      },
    },
  ],
};

Component.serverFetch = async ({ router, fpi }) => {
  const { slug } = router?.params ?? {};
  const payload = {
    slug,
    preview: router?.filterQuery?.__preview === "blog",
  };
  const { data, errors } = await fpi.executeGQL(GET_BLOG, payload);

  if (errors) {
    fpi.custom.setValue(`isBlogNotFound`, true);
  }

  return fpi.custom.setValue(`blogDetails`, {
    [slug]: data?.blog,
  });
};

export default Component;
