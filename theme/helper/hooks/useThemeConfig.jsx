import { useGlobalStore } from "fdk-core/utils";
import { getRuntimeGlobalConfig } from "../theme";

export const useThemeConfig = ({ fpi, page = "" }) => {
  // Handle case when fpi or fpi.getters is undefined
  if (!fpi || !fpi.getters) {
    return {
      globalConfig: null,
      pageConfig: {},
      pallete: {},
      listingPrice: "range",
    };
  }

  const { app_features } = useGlobalStore(fpi.getters.CONFIGURATION) || {};
  const THEME = useGlobalStore(fpi.getters.THEME);
  const current = THEME?.config?.current;
  const liveMode = THEME?.config?.current_list || THEME?.current_list;
  const mode =
    THEME?.config?.list?.find((f) => f.name === current) ||
    (!liveMode?.name || !current || liveMode.name === current
      ? liveMode
      : undefined);
  const globalConfig = getRuntimeGlobalConfig(THEME);
  const { general_setting, advance_setting } =
    mode?.global_config?.static?.props?.palette || {};

  if (page) {
    const pageConfig =
      mode?.page?.find((f) => f.page === page)?.settings?.props || {};
    return {
      globalConfig,
      pageConfig,
      pallete: { ...(general_setting || {}), ...(advance_setting || {}) },
      listingPrice: app_features?.common?.listing_price?.value || "range",
    };
  }

  return {
    globalConfig,
    pallete: { ...(general_setting || {}), ...(advance_setting || {}) },
    listingPrice: app_features?.common?.listing_price?.value || "range",
  };
};
