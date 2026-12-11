/**
 * The test copy of 514 (its own GitHub repository and web address). It shares this device's data with
 * the real site (same web address host), so it never syncs and never talks to Google: anything it
 * changes stays on this device until the real site syncs it as usual.
 */
export const TEST_SITE = import.meta.env.VITE_TEST_SITE === '1'
