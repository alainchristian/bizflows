import { BadRequestException, Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

const UNSAFE_TEXT_MESSAGE =
  'Request input must not contain NUL characters or unpaired surrogates';
const TOO_DEEP_MESSAGE = 'Request input exceeds maximum nesting depth';
export const MAX_INPUT_NESTING_DEPTH = 32;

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

export type InputInspectionResult = 'ok' | 'unsafe_text' | 'too_deep';

/**
 * Iteratively inspects strings, arrays, and plain objects (both keys and values)
 * without mutating anything or overflowing the JS call stack.
 * Rejects any nesting deeper than `maxDepth` (default 32) instead of silently
 * skipping deeper branches.
 */
export function inspectValueForUnsafeTextOrDepth(
  root: unknown,
  maxDepth = MAX_INPUT_NESTING_DEPTH,
): InputInspectionResult {
  const stack: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];

  while (stack.length > 0) {
    const frame = stack.pop()!;
    const { value, depth } = frame;

    if (value === null || value === undefined) {
      continue;
    }
    if (typeof value === 'string') {
      if (stringHasNulOrLoneSurrogate(value)) {
        return 'unsafe_text';
      }
      continue;
    }
    if (typeof value !== 'object') {
      continue;
    }
    if (depth >= maxDepth) {
      return 'too_deep';
    }
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i -= 1) {
        stack.push({ value: value[i], depth: depth + 1 });
      }
    } else {
      const entries = Object.entries(value as Record<string, unknown>);
      for (let i = entries.length - 1; i >= 0; i -= 1) {
        const [key, entry] = entries[i];
        if (stringHasNulOrLoneSurrogate(key)) {
          return 'unsafe_text';
        }
        stack.push({ value: entry, depth: depth + 1 });
      }
    }
  }

  return 'ok';
}

export function valueHasNulOrLoneSurrogate(value: unknown): boolean {
  return inspectValueForUnsafeTextOrDepth(value) !== 'ok';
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
 * before any database transaction is opened. Rejects NUL characters, unpaired
 * UTF-16 surrogates, and excessively nested payloads (> 32 levels) in request
 * paths, query strings, and bodies (including nested objects, arrays, and keys)
 * with 400 Bad Request so they never cause 500 errors or stack overflows.
 * Nothing is silently altered.
 */
@Injectable()
export class RejectUnsafeTextMiddleware implements NestMiddleware {
  use(req: Request, _res: Response, next: NextFunction): void {
    if (
      rawUrlSegmentHasNulOrLoneSurrogate(req.originalUrl) ||
      rawUrlSegmentHasNulOrLoneSurrogate(req.url) ||
      rawUrlSegmentHasNulOrLoneSurrogate(req.path)
    ) {
      throw new BadRequestException(UNSAFE_TEXT_MESSAGE);
    }

    for (const part of [req.params, req.query, req.body]) {
      const result = inspectValueForUnsafeTextOrDepth(part);
      if (result === 'unsafe_text') {
        throw new BadRequestException(UNSAFE_TEXT_MESSAGE);
      }
      if (result === 'too_deep') {
        throw new BadRequestException(TOO_DEEP_MESSAGE);
      }
    }

    next();
  }
}
