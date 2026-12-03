// HTTP API contract shared by the server (validation) and the web client (types + response checks).

import { z } from "zod";
import { ERRORS, type ErrorCode } from "./errors.ts";

/** Longest text accepted in the paste box. A pin link is far shorter; this only bounds work. */
export const MAX_INPUT_LENGTH = 2048;

export const ResolveRequestSchema = z.strictObject({
  url: z.string().trim().min(1).max(MAX_INPUT_LENGTH),
});

export const PinImageSchema = z.strictObject({
  index: z.number().int().min(0),
  /** Pixel size when known before download; the original's size, not a resized variant's. */
  width: z.number().int().positive().nullable(),
  height: z.number().int().positive().nullable(),
  /** False only when Pinterest no longer serves the original and the largest variant is used. */
  isOriginal: z.boolean(),
  preview: z.string(),
  download: z.string(),
});

export const PinAuthorSchema = z.strictObject({
  name: z.string(),
  username: z.string().nullable(),
  avatar: z.string().nullable(),
});

export const PinSchema = z.strictObject({
  id: z.string().regex(/^\d{1,25}$/),
  title: z.string(),
  author: PinAuthorSchema.nullable(),
  images: z.array(PinImageSchema).min(1),
});

const ERROR_CODES = Object.keys(ERRORS) as [ErrorCode, ...ErrorCode[]];

export const ApiErrorSchema = z.strictObject({
  error: z.strictObject({
    code: z.enum(ERROR_CODES),
    message: z.string(),
  }),
});

export type ResolveRequest = z.infer<typeof ResolveRequestSchema>;
export type PinImageDto = z.infer<typeof PinImageSchema>;
export type PinAuthorDto = z.infer<typeof PinAuthorSchema>;
export type PinDto = z.infer<typeof PinSchema>;
export type ApiError = z.infer<typeof ApiErrorSchema>;
