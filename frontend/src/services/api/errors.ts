export class NormalizedApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'NormalizedApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}
