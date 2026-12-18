import { NormalizedApiError } from '@/services/api/errors';

interface ZodDetailIssue {
  path?: Array<string | number>;
  message?: string;
}

/**
 * Extracts a concise, user-facing error message from Machine Master API errors,
 * flattening field-level Zod issue details when returned by backend validation middleware.
 */
export function getSafeMachineErrorMessage(
  error: unknown,
  fallback = 'Something went wrong while processing the machine request.',
): string {
  if (error instanceof NormalizedApiError) {
    if (Array.isArray(error.details) && error.details.length > 0) {
      const messages = error.details
        .map((item) => {
          const issue = item as ZodDetailIssue;
          if (!issue?.message) {
            return null;
          }
          const fieldPath = Array.isArray(issue.path) && issue.path.length > 0
            ? `${issue.path.join('.')}: `
            : '';
          return `${fieldPath}${issue.message}`;
        })
        .filter((msg): msg is string => Boolean(msg));

      if (messages.length > 0) {
        return messages.join(' ');
      }
    }

    if (error.message.trim().length > 0) {
      return error.message;
    }
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }

  return fallback;
}

export function isConflictApiError(error: unknown): boolean {
  return error instanceof NormalizedApiError && error.statusCode === 409;
}
