export const detailHref = (view: string, key: string, days: number) => `/diagnosis/detail?${new URLSearchParams({ view, key, days: String(days) })}`;
export const visitsHref = (view: string, key: string, days: number, step: string) =>
  `/diagnosis/visits?${new URLSearchParams({ view, key, days: String(days), step })}`;
