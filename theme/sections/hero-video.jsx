import React from "react";
import styles from "../styles/sections/hero-video.less";
import placeholderImage from "../assets/images/placeholder/hero-video.png";
import { useGlobalTranslation } from "fdk-core/utils";
import PlayIcon from "../assets/images/play.svg";
import PauseIcon from "../assets/images/pause.svg";
import { useVideoPlayer } from "../page-layouts/hero-video/useVideoPlayer";
import { useViewport, useWindowWidth } from "../helper/hooks";
import { getMediaLayout } from "../helper/media-layout";
import {
  getCustomFontSize,
  getHeadingTypographyStyles,
} from "../helper/utils";

export function Component({ props, globalConfig }) {
  const isMobileView = useViewport(0, 500);
  const {
    videoFile,
    mobileVideoFile,
    mobileVideoUrl,
    videoUrl,
    autoplay,
    hidecontrols,
    showloop,
    is_pause_button,
    title,
    coverUrl,
    padding_top,
    padding_bottom,
    height_mode,
    desktop_height,
    mobile_height,
    desktop_aspect_ratio,
    mobile_aspect_ratio,
    typography_preset,
    heading_font_size,
  } = props;
  const { t } = useGlobalTranslation("translation");
  const windowWidth = useWindowWidth();
  const isMobileViewport = windowWidth <= 768;

  const VideoUrlValue =
    typeof window !== "undefined" && isMobileView && mobileVideoUrl?.value
      ? mobileVideoUrl
      : videoUrl;

  const isUrlOnlyDesktop = videoUrl?.value && !videoFile?.value;
  const isUrlOnlyMobile = mobileVideoUrl?.value && !mobileVideoFile?.value;
  const ytDefaultAspect =
    isUrlOnlyDesktop && !(desktop_height?.value || desktop_aspect_ratio?.value);
  const ytDefaultAspectMb =
    isUrlOnlyMobile && !(mobile_height?.value || mobile_aspect_ratio?.value);

  const {
    videoRef,
    mobileVideoRef,
    ytVideoRef,
    showOverlay,
    ytOverlay,
    getVideoSource,
    getYTVideoID,
    playVideo,
    closeVideo,
    handleVideoClick,
    setShowOverlay,
    setIsLoading,
    isYoutube,
    isValidUrl,
    isMobile,
    isIOS,
    getImgSrcSet,
    getMobileVideoSource,
  } = useVideoPlayer({
    videoUrl: VideoUrlValue,
    mobileVideoUrl,
    videoFile,
    mobileVideoFile,
    autoplay,
    hidecontrols,
    showloop,
    globalConfig,
  });

  const isCustomTypography = typography_preset?.value === "custom";
  const headingFontSize = isCustomTypography
    ? getCustomFontSize(heading_font_size?.value || "28", "heading")
    : undefined;

  const dynamicStyles = {
    paddingTop: `${padding_top?.value ?? 0}px`,
    paddingBottom: `${padding_bottom?.value ?? 16}px`,
    ...(isCustomTypography &&
      headingFontSize && { "--section-heading-size": headingFontSize }),
    ...getHeadingTypographyStyles(props),
  };

  const hasHeightConfig =
    height_mode?.value &&
    height_mode.value !== "auto" &&
    (height_mode.value === "aspect_ratio" ||
      height_mode.value === "fixed_height");

  const mediaLayout =
    (hasHeightConfig
      ? getMediaLayout(
          {
            height_mode,
            desktop_height,
            mobile_height,
            desktop_aspect_ratio,
            mobile_aspect_ratio,
          },
          isMobileViewport,
          16 / 9
        )
      : null) || {};

  const isAspectRatio = mediaLayout?.isAspectRatio ?? false;
  const isFixedHeight = mediaLayout?.isFixedHeight ?? false;
  const mediaWrapperStyle = mediaLayout?.style ?? undefined;

  const videoWrapperClass = [
    styles.video_container,
    hasHeightConfig && styles.mediaShell,
    isAspectRatio && styles.mediaShellAspect,
    isFixedHeight && styles.mediaShellFixedHeight,
  ]
    .filter(Boolean)
    .join(" ");

  const mobilePlaceHolder = Boolean(
    mobileVideoFile?.value ||
    mobileVideoUrl?.value ||
    videoFile?.value ||
    videoUrl?.value
  );

  const desktopPlaceHolder = Boolean(videoFile?.value || videoUrl?.value);

  const shouldShowImage = !mobilePlaceHolder;

  const VideoControls = () => {
    return (
      <>
        {showOverlay && (
          <div
            onClick={playVideo}
            className={`overlay-noimage:${coverUrl?.value} youtube-noimage: ${isYoutube()}`}
          >
            {coverUrl?.value && (
              <div
                className={styles.overlay__image}
                style={{
                  background: `#ccc url(${coverUrl?.value}) center/cover no-repeat `,
                }}
              ></div>
            )}
            {isMobile && !hidecontrols?.value ? null : (
              <div className={styles.overlay__content}>
                <div id="play" className={styles.overlay__playButton}>
                  <PlayIcon />
                </div>
              </div>
            )}
          </div>
        )}

        {is_pause_button?.value && !showOverlay && ytOverlay && (
          <div className={styles.pauseButton} onClick={closeVideo}>
            <PauseIcon />
          </div>
        )}

        {shouldShowImage && (
          <img
            className={`${styles.imagePlaceholder} ${styles.mediaFill} ${
              !desktopPlaceHolder ? styles.showDesktopPlaceholder : ""
            } ${!mobilePlaceHolder ? styles.showImagePlaceholder : ""}`}
            src={coverUrl?.value || placeholderImage}
            alt={t("resource.common.placeholder")}
            srcSet={getImgSrcSet()}
          />
        )}
      </>
    );
  };
  return (
    <section style={dynamicStyles}>
      {title?.value && (
        <h2 className={`fx-title ${styles.video_heading} fontHeader`}>
          {title?.value}
        </h2>
      )}

      <div
        className={`${videoWrapperClass} ${styles.show_on_desktop} ${
          ytDefaultAspect ? styles.ytDefaultAspect : ""
        }`}
        style={mediaWrapperStyle}
      >
        {videoFile?.value ? (
          <video
            ref={videoRef}
            onClick={
              isIOS() && !hidecontrols?.value ? undefined : handleVideoClick
            }
            width="100%"
            poster={coverUrl?.value}
            autoPlay={autoplay?.value}
            muted={autoplay?.value}
            loop={showloop?.value}
            controls={!hidecontrols?.value}
            webkit-playsinline="true"
            playsInline
            onPause={() => setShowOverlay(true)}
            onEnded={() => setShowOverlay(true)}
            onPlay={() => setShowOverlay(false)}
            onLoadedData={() => setIsLoading(false)}
            onProgress={() => setIsLoading(false)}
            preload="auto"
            src={getVideoSource}
            allowFullScreen
            className={`${styles.mediaFill} ${styles.videoElement}`}
          ></video>
        ) : (
          isYoutube() &&
          isValidUrl &&
          !isMobile && (
            <div
              className={`${styles.youtube_wrapper} ${styles.mediaFill} ${
                !desktop_aspect_ratio?.value && !desktop_height?.value
                  ? styles.default_ratio
                  : ""
              }`}
            >
              <div
                className={styles.yt_video}
                ref={ytVideoRef}
                id={`yt-video-${getYTVideoID(videoUrl?.value)}`}
                data-videoid={getYTVideoID(videoUrl?.value)}
                data-videometa={JSON.stringify(props)}
                allowFullScreen
              ></div>
            </div>
          )
        )}
        <VideoControls />
      </div>

      <div
        className={`${videoWrapperClass} ${styles.show_on_mobile} ${
          ytDefaultAspectMb ? styles.ytDefaultAspectMb : ""
        }`}
        style={mediaWrapperStyle}
      >
        {mobileVideoFile?.value || videoFile?.value ? (
          <video
            ref={mobileVideoRef}
            onClick={
              isIOS() && !hidecontrols?.value ? undefined : handleVideoClick
            }
            width="100%"
            poster={coverUrl?.value}
            autoPlay={autoplay?.value}
            muted={autoplay?.value}
            loop={showloop?.value}
            controls={!hidecontrols?.value}
            webkit-playsinline="true"
            playsInline
            onPause={() => setShowOverlay(true)}
            onEnded={() => setShowOverlay(true)}
            onPlay={() => setShowOverlay(false)}
            onLoadedData={() => setIsLoading(false)}
            onProgress={() => setIsLoading(false)}
            preload="auto"
            src={getMobileVideoSource || getVideoSource}
            allowFullScreen
            className={`${styles.mediaFill} ${styles.videoElement}`}
          ></video>
        ) : (
          isYoutube() &&
          VideoUrlValue &&
          isMobile && (
            <div
              className={`${styles.youtube_wrapper} ${styles.mediaFill} ${
                !mobile_aspect_ratio?.value && !mobile_height?.value
                  ? styles.default_ratio
                  : ""
              }`}
            >
              <div
                className={styles.yt_video}
                ref={ytVideoRef}
                id={`yt-video-${getYTVideoID(mobileVideoUrl?.value)}`}
                data-videoid={getYTVideoID(mobileVideoUrl?.value)}
                data-videometa={JSON.stringify(props)}
                allowFullScreen
              ></div>
            </div>
          )
        )}
        <VideoControls />
      </div>
    </section>
  );
}

export const settings = {
  label: "t:resource.sections.hero_video.hero_video",
  props: [
    {
      type: "video",
      id: "mobileVideoFile",
      default: false,
      label: "t:resource.sections.hero_video.mobile_primary_video",
    },
    {
      id: "mobileVideoUrl",
      type: "text",
      label: "t:resource.sections.hero_video.mobile_video_url",
      default: "",
      info: "t:resource.sections.hero_video.video_support_mp4_youtube",
    },
    {
      type: "video",
      id: "videoFile",
      default: false,
      label: "t:resource.sections.hero_video.primary_video",
    },
    {
      id: "videoUrl",
      type: "text",
      label: "t:resource.sections.hero_video.video_url",
      default: "",
      info: "t:resource.sections.hero_video.video_support_mp4_youtube",
    },
    {
      type: "checkbox",
      id: "autoplay",
      default: true,
      label: "t:resource.sections.hero_video.autoplay",
      info: "t:resource.sections.hero_video.enable_autoplay_muted",
    },
    {
      type: "checkbox",
      id: "hidecontrols",
      default: true,
      label: "t:resource.sections.hero_video.hide_video_controls",
      info: "t:resource.sections.hero_video.disable_video_controls",
    },
    {
      type: "checkbox",
      id: "showloop",
      default: true,
      label: "t:resource.sections.hero_video.play_video_loop",
      info: "t:resource.sections.hero_video.disable_video_loop",
    },
    {
      type: "checkbox",
      id: "is_pause_button",
      default: true,
      label: "t:resource.sections.hero_video.display_pause_on_hover",
      info: "t:resource.sections.hero_video.display_pause_on_hover_info",
    },
    {
      type: "text",
      id: "title",
      default: "",
      label: "t:resource.common.heading",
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
      id: "coverUrl",
      type: "image_picker",
      label: "t:resource.sections.hero_video.thumbnail_image",
      default: "",
      options: {
        aspect_ratio: "16:9",
        aspect_ratio_strict_check: false,
        maxSize: 5120,
        file_types: ["image/png", "image/jpeg"],
        min_resolution: { width: 1920, height: 1080 },
        max_resolution: { width: 5120, height: 2880 },
      },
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
      default: 0,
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
};
export default Component;
