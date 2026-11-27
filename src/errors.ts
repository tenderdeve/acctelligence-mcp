export type ErrorCode = 'NOT_FOUND' | 'VALIDATION_ERROR';

/** An expected error whose message is safe to show to the client. */
export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export const notFound = (message: string, details?: Record<string, unknown>) =>
  new AppError('NOT_FOUND', message, details);

export const invalid = (message: string, details?: Record<string, unknown>) =>
  new AppError('VALIDATION_ERROR', message, details);
