/**
 * How the desk's money may be spread (owner 2026-11-30): shares of the desk's whole value, a position counted with its
 * share of the hedge account (@mm/nav exposure.ts). They bound what the desk suggests, never what the owner enters by
 * hand.
 */
export const EXPOSURE_LIMITS = {
  /** The most on one protocol. */
  protocolMax: 0.75,
  /** The most on one asset, whatever the protocols and the chains its pools are on. */
  assetMax: 0.5,
} as const;

/**
 * The points programmes the desk keeps a share for, by protocol id: `minShare`, the least of the desk's value kept on
 * the protocol; `url`, the programme's own page. Metric's (read 2026-11-30): 1,000,000 points a week shared between its
 * users by criteria it does not publish, with no stated conversion. They cannot be valued, hence a floor (owner
 * 2026-11-30: "at least 30% of the desk for now on Metric for points purposes").
 */
export const POINTS_PROGRAMS: Readonly<Record<string, { url: string; minShare: number }>> = {
  metric: { url: 'https://docs.metric.xyz/use-metric/points', minShare: 0.3 },
};
