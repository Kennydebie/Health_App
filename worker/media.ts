/** The MEDIA binding shared by private account photos and imported product illustrations. */
export interface MediaObjectBody {
  body: ReadableStream<Uint8Array>;
  size?: number;
  httpMetadata?: { contentType?: string };
  customMetadata?: Record<string, string>;
}

export interface MediaBucket {
  put(key: string, value: ArrayBuffer, options?: {
    httpMetadata?: { contentType?: string };
    customMetadata?: Record<string, string>;
    onlyIf?: Headers;
  }): Promise<unknown | null>;
  head?(key: string): Promise<{ httpEtag: string; customMetadata?: Record<string, string> } | null>;
  get(key: string): Promise<MediaObjectBody | null>;
  delete(key: string | string[]): Promise<void>;
}
