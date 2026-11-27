import type { CallToolResult, ServerContext } from '@modelcontextprotocol/server';
import { AppError } from '../errors.js';
import type { Logger } from '../logger.js';

interface RunOptions<T> {
  logger: Logger;
  tool: string;
  ctx: ServerContext;
  /** Number of records in the result, used in the log line. */
  count?: (output: T) => number;
}

/** Id of the signed in user taken from the access token. */
export function userIdOf(ctx: ServerContext): string | undefined {
  const userId = ctx.http?.authInfo?.extra?.userId;
  return typeof userId === 'string' && userId !== '' ? userId : undefined;
}

/** Returns the user id for tools that need it and throws if the token carries no user id. */
export function requireUserId(ctx: ServerContext): string {
  const userId = userIdOf(ctx);
  if (!userId) throw new Error('Authenticated user id missing from request context');
  return userId;
}

const toText = (value: unknown): CallToolResult['content'] => [{ type: 'text', text: JSON.stringify(value) }];

/** Runs a tool, logs the tool, user, duration and outcome, and turns failures into readable tool errors. */
export async function runTool<T extends object>(
  options: RunOptions<T>,
  work: () => Promise<T>,
): Promise<CallToolResult> {
  const { logger, tool, ctx, count } = options;
  const userId = userIdOf(ctx);
  const startedAt = performance.now();
  const durationMs = () => Math.round(performance.now() - startedAt);

  try {
    const output = await work();
    logger.info({ tool, userId, durationMs: durationMs(), outcome: 'ok', resultCount: count?.(output) }, 'tool call');
    return { content: toText(output), structuredContent: output };
  } catch (err) {
    if (err instanceof AppError) {
      logger.info({ tool, userId, durationMs: durationMs(), outcome: 'error', errorCode: err.code }, 'tool call');
      const error = { code: err.code, message: err.message, ...(err.details && { details: err.details }) };
      return { isError: true, content: toText({ error }) };
    }
    logger.error({ err, tool, userId, durationMs: durationMs(), outcome: 'failed' }, 'tool call failed');
    return {
      isError: true,
      content: toText({ error: { code: 'INTERNAL_ERROR', message: 'Unexpected server error. It has been logged.' } }),
    };
  }
}
