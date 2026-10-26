/**
 * Thin application logger used by scheduled jobs and helpers.
 * Keeps a single place to swap console for a richer backend later.
 */
export default class AppLogger {
    public static info(message: string, ...args: unknown[]): void {
        console.log(`[INFO] ${message}`, ...args);
    }

    public static warn(message: string, ...args: unknown[]): void {
        console.warn(`[WARN] ${message}`, ...args);
    }

    public static error(message: string, ...args: unknown[]): void {
        console.error(`[ERROR] ${message}`, ...args);
    }
}
