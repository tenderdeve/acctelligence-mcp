import { pino, type Logger } from 'pino';

export type { Logger };

// Safety net that hides secrets and emails if they ever end up in a log entry.
const REDACT_PATHS = [
  '*.password',
  '*.token',
  '*.access_token',
  '*.refresh_token',
  '*.client_secret',
  '*.code_verifier',
  '*.email',
];

export function createLogger(level: string, pretty = false): Logger {
  return pino({
    level,
    base: { service: 'acctelligence-mcp' },
    redact: { paths: REDACT_PATHS, censor: '[redacted]' },
    ...(pretty && {
      transport: { target: 'pino-pretty', options: { translateTime: 'SYS:HH:MM:ss.l', ignore: 'service' } },
    }),
  });
}
