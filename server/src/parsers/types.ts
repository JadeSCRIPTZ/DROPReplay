import type { ReplayData } from '../../../shared/src/types';

export interface ParseProgress {
  stage: string;
  /** 0..1 */
  progress: number;
  message: string;
}

export interface ParseRequest {
  filePath: string;
  /** Display name only. Never used to open files. */
  fileName: string;
  fileSizeBytes: number;
  sampleIntervalSec: number;
  onProgress?: (p: ParseProgress) => void;
}

export interface ParseOutput {
  data: ReplayData;
  /** Flat Float32 buffer, TRACK_STRIDE floats per sample (see shared/constants). */
  tracks: Float32Array;
}

/**
 * A replay parser. Implementations turn a .replay file into the normalized
 * ReplayData + track buffer. Adding another parser (for example the C#
 * FortniteReplayDecompressor behind a CLI) means implementing this interface
 * and registering it in registry.ts — nothing else in the app changes.
 */
export interface ReplayParserAdapter {
  readonly id: string;
  readonly displayName: string;
  readonly version: string;
  parse(req: ParseRequest): Promise<ParseOutput>;
}

export type ParseErrorCode =
  | 'NOT_A_REPLAY'
  | 'PARSE_FAILED'
  | 'UNSUPPORTED_PARSER'
  | 'WORKER_CRASHED'
  | 'OUT_OF_MEMORY';

/** An error whose message is safe to show to end users (no paths, no stacks). */
export class ReplayParseError extends Error {
  constructor(
    public readonly code: ParseErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'ReplayParseError';
  }
}
