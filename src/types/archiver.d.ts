declare module 'archiver' {
  import type { Readable } from 'node:stream';

  export interface ZipArchiveOptions {
    zlib?: { level?: number };
    comment?: string;
  }

  export class ZipArchive extends Readable {
    constructor(options?: ZipArchiveOptions);
    file(filepath: string, data: { name: string }): this;
    append(source: string | Buffer, data: { name: string }): this;
    finalize(): Promise<void>;
    pipe<T extends NodeJS.WritableStream>(destination: T): T;
  }
}
