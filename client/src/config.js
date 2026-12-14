// One place for the site-wide constants.
export const SITE_NAME = 'scheduler.remote.radio';
export const SITE_URL = 'https://scheduler.remote.radio';
export const GITHUB_URL = 'https://github.com/w1ve/scheduler';
// Always the newest GitHub release: GitHub redirects /releases/latest/download/<file>
// to that file in the latest release, which .github/workflows/release.yml builds.
export const DESKTOP_DOWNLOAD_URL = `${GITHUB_URL}/releases/latest/download/RemoteRadioScheduler.exe`;
export const RELEASES_URL = `${GITHUB_URL}/releases`;
export const LICENSE_URL = `${GITHUB_URL}/blob/main/LICENSE`;

// Languages: code and native name (shown as-is in every UI language).
export const LANGUAGES = [
  ['en', 'English'],
  ['fr', 'Fran\u00e7ais'],
  ['de', 'Deutsch'],
  ['it', 'Italiano'],
  ['es', 'Espa\u00f1ol'],
  ['pt', 'Portugu\u00eas'],
  ['nl', 'Nederlands'],
  ['da', 'Dansk'],
  ['sv', 'Svenska'],
  ['fi', 'Suomi'],
  ['hr', 'Hrvatski'],
  ['el', '\u0395\u03bb\u03bb\u03b7\u03bd\u03b9\u03ba\u03ac'],
  ['ja', '\u65e5\u672c\u8a9e'],
  ['zh', '\u4e2d\u6587'],
];

// Must match section 7 of docs/DESIGN.md.
export const STATUS_KEYS = ['available', 'radio_down', 'power_off', 'off_notice'];

// Donations to support the free hosted service.
export const DONATE_URL = 'https://remote.radio/#donate';
