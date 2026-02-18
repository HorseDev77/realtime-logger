/**
 * Simple logging utility
 */

export function logInfo(message: string, ...args: unknown[]): void {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [INFO] ${message}`, ...args);
}

export function logError(message: string, ...args: unknown[]): void {
  const timestamp = new Date().toISOString();
  console.error(`[${timestamp}] [ERROR] ${message}`, ...args);
}

export function logWarn(message: string, ...args: unknown[]): void {
  const timestamp = new Date().toISOString();
  console.warn(`[${timestamp}] [WARN] ${message}`, ...args);
}

export function logDebug(message: string, ...args: unknown[]): void {
  const timestamp = new Date().toISOString();
  console.debug(`[${timestamp}] [DEBUG] ${message}`, ...args);
}
