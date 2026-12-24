/** What to paste into each ad platform so that visits arrive with the ad's IDs. */
export const AD_LINKS = [
  {
    platform: 'Meta',
    where: 'Ad level → Tracking → URL parameters',
    params:
      'utm_source=meta&utm_medium=paid_social&utm_campaign={{campaign.name}}&utm_content={{ad.name}}&utm_term={{adset.name}}&cid={{campaign.id}}&asid={{adset.id}}&adid={{ad.id}}&plc={{placement}}',
    note: 'Meta fixes the three names when the ad is first published. Reports group by ID, so renaming later is safe.',
  },
  {
    platform: 'Google',
    where: 'Account settings → Tracking → Final URL suffix',
    params:
      'utm_source=google&utm_medium=cpc&utm_campaign={campaignid}&utm_content={creative}&utm_term={keyword}&agid={adgroupid}&mt={matchtype}&net={network}',
    note: 'Keep auto-tagging on as well.',
  },
  {
    platform: 'TikTok',
    where: 'Ad level → Destination → Build URL parameters',
    params:
      'utm_source=tiktok&utm_medium=paid_social&utm_campaign=__CAMPAIGN_NAME__&utm_content=__CID_NAME__&cid=__CAMPAIGN_ID__&agid=__AID__&adid=__CID__&plc=__PLACEMENT__',
    note: 'In Smart+ campaigns, use __ADID_V2__ in place of __CID__.',
  },
] as const;
