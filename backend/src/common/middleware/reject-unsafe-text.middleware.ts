import { BadRequestException, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const UNSAFE_TEXT_MESSAGE =
  'Request input must not contain NUL characters or unpaired surrogates';

/**
 * Returns true if `value` contains a NUL character (U+0000) or an unpaired
 * UTF-16 surrogate (U+D800–U+DFFF not forming a valid surrogate pair).
 * Valid surrogate pairs (e.g. emoji or supplementary CJK characters) are allowed.
 */
export function stringHasNulOrLoneSurrogate(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code === 0x00) {
      return true;
    }
    if (code >= 0xd800 && code <= 0xdbff) {
      const next = i + 1 < value.length ? value.charCodeAt(i + 1) : 0;
      if (next < 0xdc00 || next > 0xdfff) {
        return true;
      }
      i += 1; // valid surrogate pair
    } else if (code >= 0xdc00 && code <= 0xdfff) {
      return true;
    }
  }
  return false;
}

/**
 * Recursively inspects strings, arrays, and plain objects (both keys and values)
 * without mutating anything.
 */
export function valueHasNulOrLoneSurrogate(value: unknown, depth = 0): boolean {
  if (depth > 32 || value === null || value === undefined) {
    return false;
  }
  if (typeof value === 'string') {
    return stringHasNulOrLoneSurrogate(value);
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      if (valueHasNulOrLoneSurrogate(item, depth + 1)) {
        return true;
      }
    }
    return false;
  }
  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (
        stringHasNulOrLoneSurrogate(key) ||
        valueHasNulOrLoneSurrogate(entry, depth + 1)
      ) {
        return true;
      }
    }
  }
  return false;
}

function rawUrlSegmentHasNulOrLoneSurrogate(raw: string | undefined): boolean {
  if (!raw) return false;
  if (stringHasNulOrLoneSurrogate(raw)) return true;
  // Detect percent-encoded NUL (%00) or UTF-8 encoded surrogates (%ED%A0%80–%ED%BF%BF)
  if (/%00/i.test(raw) || /%ed%[ab][0-9a-f]%[89ab][0-9a-f]/i.test(raw)) {
    return true;
  }
  try {
    if (stringHasNulOrLoneSurrogate(decodeURIComponent(raw))) {
      return true;
    }
  } catch {
    // Malformed percent-encoding in path/query — check parts individually
  }
  return false;
}

/**
 * Central middleware applied to every route (tenant, platform, and public)
 * before any database transaction is opened. Rejects NUL characters and
 * unpaired UTF-16 surrogates in request paths, query strings, and bodies
 * (including nested objects, arrays, and keys) with 400 Bad Request so they
 * never reach PostgreSQL text/jsonb columns and cause 500 errors.
 * Nothing is silently altered.
 */
@Injectable()
export class RejectUnsafeTextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    if (
      rawUrlSegmentHasNulOrLoneSurrogate(req.originalUrl) ||
      rawUrlSegmentHasNulOrLoneSurrogate(req.url) ||
      rawUrlSegmentHasNulOrLoneSurrogate(req.path) ||
      valueHasNulOrLoneSurrogate(req.params) ||
      valueHasNulOrLoneSurrogate(req.query) ||
      valueHasNulOrLoneSurrogate(req.body)
    ) {
      throw new BadRequestException(UNSAFE_TEXT_MESSAGE);
    }
    next();
  }
}
