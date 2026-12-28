export declare const API: string;
export declare const KEY_URL: string;
export declare const USAGE: string;
export declare const DEFAULT_INTERVAL: number;
export declare const MIN_INTERVAL: number;
export declare const HIGH_PROGRESS_THRESHOLD: number;

export declare class MemecoinApiError extends Error {
  constructor(message: string, status?: number, code?: string, retryAfter?: number);
  name: 'MemecoinApiError';
  status?: number;
  code?: string;
  retryAfter?: number;
  toJSON(): { name: string; message: string; status?: number; code?: string; retryAfter?: number };
}

export interface CallOptions {
  key?: string;
  baseUrl?: string;
  timeoutMs?: number;
  signal?: AbortSignal;
  retry?: boolean | number;
  baseDelayMs?: number;
  [key: string]: unknown;
}

export interface WatchResult {
  data: any;
  events: any[];
  text: string;
}

export interface WatchOptions {
  signal?: AbortSignal;
  onCycle?: (cycle: WatchResult) => void;
  onError?: (error: unknown) => void;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

export declare function graduating(...args: any[]): any;
export declare function graduated(...args: any[]): any;
export declare function view(data: any): string;
export declare function csv(data: any): string;
export declare function parseInterval(raw: unknown): number;
export declare function watch(args: { _?: string[]; [key: string]: unknown }, options?: WatchOptions): Promise<null>;
export declare function run(args: { _: string[]; [key: string]: unknown }, options?: WatchOptions): Promise<{ data: any; text: string } | null>;
