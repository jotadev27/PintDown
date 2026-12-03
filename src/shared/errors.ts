// API error contract shared by the server (status mapping) and the web (user messages).
// See docs/ARCHITECTURE.md → Errors and solutions.

export interface ErrorSpec {
  /** HTTP status the server responds with. */
  readonly status: number;
  /** Short, user-facing message: what happened and what to do next. */
  readonly message: string;
}

export const ERRORS = {
  INVALID_URL: {
    status: 400,
    message: "That isn't a Pinterest pin link. Copy it from the pin's Share button.",
  },
  SHORT_LINK_FAILED: {
    status: 422,
    message: "This short link doesn't open a pin. Paste the full pin link instead.",
  },
  PIN_NOT_FOUND: { status: 404, message: "This pin is private or was removed." },
  VIDEO_PIN: { status: 422, message: "This pin is a video. PintDown saves images only." },
  NO_IMAGE_FOUND: { status: 502, message: "Pinterest changed something. Try again later." },
  UPSTREAM_RATE_LIMITED: { status: 503, message: "Pinterest is busy. Try again in a minute." },
  UPSTREAM_BLOCKED: { status: 502, message: "Pinterest refused the request. Try again later." },
  UPSTREAM_TIMEOUT: { status: 504, message: "Pinterest didn't answer in time. Try again." },
  NETWORK_OFFLINE: { status: 503, message: "No internet connection. Check it and try again." },
  IMAGE_TOO_LARGE: { status: 413, message: "This image is too large to process safely." },
  IMAGE_DECODE_FAILED: { status: 422, message: "The image file is damaged and can't be saved." },
  BAD_REQUEST: { status: 400, message: "Invalid request." },
  NOT_FOUND: { status: 404, message: "Not found." },
  FORBIDDEN_REQUEST: { status: 403, message: "Request blocked." },
  INTERNAL: { status: 500, message: "Something went wrong. Try again." },
} as const satisfies Record<string, ErrorSpec>;

export type ErrorCode = keyof typeof ERRORS;

export const isErrorCode = (value: unknown): value is ErrorCode =>
  typeof value === "string" && Object.hasOwn(ERRORS, value);
