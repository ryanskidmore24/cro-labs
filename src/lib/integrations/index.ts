// ─── Re-exports ─────────────────────────────────────────────────────────────

export {
  getGoogleAuthUrl,
  exchangeGoogleCode,
  refreshGoogleToken,
  getAuthenticatedClient,
  type GoogleScopeKey,
  type GoogleTokens,
} from "./google-auth";

export {
  getFunnelData,
  getPageMetrics,
  getUserFlowData,
  getTrafficSources,
  getDeviceBreakdown,
  getConversionEvents,
  type FunnelStep,
  type FunnelStepResult,
  type PageMetric,
  type UserFlowPath,
  type TrafficSource,
  type DeviceMetric,
  type ConversionEvent,
  type DateRange,
} from "./ga4-client";

export {
  getSearchQueries,
  getPagePerformance,
  getQueryTrends,
  type SearchQueryFilter,
  type SearchQueryRow,
  type PagePerformanceRow,
  type QueryTrendPoint,
} from "./search-console-client";

export {
  type SmartEvent,
  type DashboardMetrics,
} from "./clarity-client";

// ─── Integration Client Helper ─────────────────────────────────────────────

import { prisma } from "@/lib/prisma";
import { IntegrationType, type Integration } from "@prisma/client";
import { refreshGoogleToken } from "./google-auth";
import { readTokens, saveIntegration } from "./store";

import * as ga4 from "./ga4-client";
import * as searchConsole from "./search-console-client";

export interface GA4Client {
  type: "GA4";
  accessToken: string;
  getFunnelData: (
    propertyId: string,
    funnelSteps: ga4.FunnelStep[],
    dateRange: ga4.DateRange
  ) => Promise<ga4.FunnelStepResult[]>;
  getPageMetrics: (
    propertyId: string,
    dateRange: ga4.DateRange,
    dimensions?: string[]
  ) => Promise<ga4.PageMetric[]>;
  getUserFlowData: (
    propertyId: string,
    dateRange: ga4.DateRange
  ) => Promise<ga4.UserFlowPath[]>;
  getTrafficSources: (
    propertyId: string,
    dateRange: ga4.DateRange
  ) => Promise<ga4.TrafficSource[]>;
  getDeviceBreakdown: (
    propertyId: string,
    dateRange: ga4.DateRange
  ) => Promise<ga4.DeviceMetric[]>;
  getConversionEvents: (
    propertyId: string,
    dateRange: ga4.DateRange
  ) => Promise<ga4.ConversionEvent[]>;
}

export interface SearchConsoleClient {
  type: "SEARCH_CONSOLE";
  accessToken: string;
  getSearchQueries: (
    siteUrl: string,
    dateRange: searchConsole.DateRange,
    filters?: searchConsole.SearchQueryFilter[]
  ) => Promise<searchConsole.SearchQueryRow[]>;
  getPagePerformance: (
    siteUrl: string,
    dateRange: searchConsole.DateRange
  ) => Promise<searchConsole.PagePerformanceRow[]>;
  getQueryTrends: (
    siteUrl: string,
    query: string,
    dateRange: searchConsole.DateRange
  ) => Promise<searchConsole.QueryTrendPoint[]>;
}

export type IntegrationClient = GA4Client | SearchConsoleClient;

/** A token that works now. Google's last an hour and are renewed here. */
export async function freshAccessToken(integration: Integration): Promise<string> {
  const { accessToken, refreshToken } = readTokens(integration);
  if (!refreshToken || !integration.expiresAt || integration.expiresAt > new Date(Date.now() + 60_000)) return accessToken;
  const refreshed = await refreshGoogleToken(refreshToken);
  await saveIntegration(integration.organizationId, integration.type, refreshed);
  return refreshed.accessToken;
}

/**
 * Fetch stored credentials for a user's integration and return
 * a configured client with bound access tokens.
 *
 * For Google integrations, automatically refreshes expired tokens.
 */
export async function getIntegrationClient(
  /** Everything else is copied into our own tables first: see lib/diagnosis/refresh.ts and lib/tracking. */
  type: "GA4" | "SEARCH_CONSOLE",
  orgId: string
): Promise<IntegrationClient> {
  const integration = await prisma.integration.findFirst({
    where: { organizationId: orgId, type, enabled: true },
  });

  if (!integration) {
    throw new Error(
      `No ${type} integration found for org ${orgId}. Please connect the integration first.`
    );
  }

  const accessToken = await freshAccessToken(integration);

  switch (type) {
    case IntegrationType.GA4:
      return {
        type: "GA4",
        accessToken,
        getFunnelData: (propertyId, funnelSteps, dateRange) =>
          ga4.getFunnelData(propertyId, funnelSteps, dateRange, accessToken),
        getPageMetrics: (propertyId, dateRange, dimensions) =>
          ga4.getPageMetrics(propertyId, dateRange, accessToken, dimensions),
        getUserFlowData: (propertyId, dateRange) =>
          ga4.getUserFlowData(propertyId, dateRange, accessToken),
        getTrafficSources: (propertyId, dateRange) =>
          ga4.getTrafficSources(propertyId, dateRange, accessToken),
        getDeviceBreakdown: (propertyId, dateRange) =>
          ga4.getDeviceBreakdown(propertyId, dateRange, accessToken),
        getConversionEvents: (propertyId, dateRange) =>
          ga4.getConversionEvents(propertyId, dateRange, accessToken),
      };

    case IntegrationType.SEARCH_CONSOLE:
      return {
        type: "SEARCH_CONSOLE",
        accessToken,
        getSearchQueries: (siteUrl, dateRange, filters) =>
          searchConsole.getSearchQueries(siteUrl, dateRange, accessToken, filters),
        getPagePerformance: (siteUrl, dateRange) =>
          searchConsole.getPagePerformance(siteUrl, dateRange, accessToken),
        getQueryTrends: (siteUrl, query, dateRange) =>
          searchConsole.getQueryTrends(siteUrl, query, dateRange, accessToken),
      };

    default: {
      const _exhaustive: never = type;
      throw new Error(`Unknown integration type: ${_exhaustive}`);
    }
  }
}
