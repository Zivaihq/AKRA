import { StatusType } from "./status.types";

/**
 * Two-color palette matching the typing bar style:
 * Only two colors:
 * 1. Pure Crisp White (#FFFFFF)
 * 2. Translucent Glass White (rgba(255, 255, 255, 0.32))
 * (Removed green, removed blue, removed orange)
 */
export const statusColors: Record<StatusType, string> = {
  success: "#FFFFFF",
  degraded: "rgba(255, 255, 255, 0.32)",
  error: "rgba(255, 255, 255, 0.32)",
  info: "#FFFFFF",
  empty: "rgba(255, 255, 255, 0.10)",
};
