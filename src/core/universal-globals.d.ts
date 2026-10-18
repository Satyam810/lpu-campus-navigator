/**
 * The few runtime APIs core/ may rely on. Each exists in browsers, Node 18+ and
 * Deno (Supabase Edge Functions). core/ is compiled without the DOM library, so
 * anything browser-only (window, document, localStorage, fetch...) stays a type
 * error and must be passed in by the caller instead.
 */
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean });
  decode(input?: Uint8Array): string;
}
