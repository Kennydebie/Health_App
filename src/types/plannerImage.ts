/** Provenance for a cached recipe image or a licensed cooking illustration. */
export interface PlannerImageMetadata {
  url: string;
  sourceUrl: string;
  sourceName: string;
  author: string | null;
  license: string;
  licenseUrl: string;
  kind: 'source' | 'illustration';
  verifiedAt: string;
  width: number | null;
  height: number | null;
}

export interface PicnicImageMetadata {
  source: 'picnic';
  observedAt: string;
  size: 'small';
}
