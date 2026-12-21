import { env } from '../config/env.js';

type LogLevel = 'debug' | 'info' | 'warn' | 'error' | 'silent';

const priorities: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40,
  silent: 100,
};

function write(
  level: Exclude<LogLevel, 'silent'>,
  message: string,
  meta?: Record<string, unknown>,
) {
  if (priorities[level] < priorities[env.LOG_LEVEL]) {
    return;
  }

  const entry = JSON.stringify({
    level,
    timestamp: new Date().toISOString(),
    message,
    ...meta,
  });

  if (level === 'error') {
    console.error(entry);
  } else if (level === 'warn') {
    console.warn(entry);
  } else {
    console.log(entry);
  }
}

export const logger = {
  debug(message: string, meta?: Record<string, unknown>) {
    write('debug', message, meta);
  },
  info(message: string, meta?: Record<string, unknown>) {
    write('info', message, meta);
  },
  warn(message: string, meta?: Record<string, unknown>) {
    write('warn', message, meta);
  },
  error(message: string, meta?: Record<string, unknown>) {
    write('error', message, meta);
  },
};
