/** Shared constants and utilities used by both widget-task-handler and WidgetConfigurationScreen. */

/** After changing these, run `npm run generate:widget-keys` to refresh iOS `WidgetStorageKeys.generated.swift`. */
export const WIDGET_DATA_KEY = "widget_status_data";
export const WIDGET_CONFIG_KEY_PREFIX = "widget_config_";
export const WIDGET_CONFIG_BACKGROUND_PREFIX = "widget_config_background_";
export const IS_PREMIUM_KEY = "is_premium";
/** Set to "true" on logout so late pushes can't re-populate widget data. Cleared only on login. */
export const WIDGET_LOGGED_OUT_KEY = "widget_logged_out";
/** JSON map of removed friend id -> removal time, so a status push sent before it can't re-add them. */
export const WIDGET_REMOVED_FRIENDS_KEY = "widget_removed_friends";
