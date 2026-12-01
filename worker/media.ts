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
  }): Promise<unknown>;
  get(key: string): Promise<MediaObjectBody | null>;
  delete(key: string | string[]): Promise<void>;
  list(options: { prefix: string; cursor?: string; limit?: number; include?: Array<'httpMetadata' | 'customMetadata'> }): Promise<{
    objects: Array<{ key: string; size?: number; httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }>;
    truncated: boolean;
    cursor?: string;
  }>;
}
