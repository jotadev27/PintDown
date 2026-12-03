import type { ErrorCode } from "../../shared/errors.ts";

/**
 * Expected failure with a code from the shared error contract.
 * `message` is internal detail for local logs only; clients get the contract's message for `code`.
 */
export class DomainError extends Error {
  readonly code: ErrorCode;

  constructor(code: ErrorCode, detail?: string, options?: ErrorOptions) {
    super(detail ?? code, options);
    this.name = "DomainError";
    this.code = code;
  }
}

export const isDomainError = (error: unknown): error is DomainError => error instanceof DomainError;
