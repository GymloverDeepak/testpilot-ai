// App-wide constants. The version is read from client/package.json at build time.
import { version } from '../../package.json';

export const APP_NAME = 'TestPilot AI';
export const APP_TAGLINE = 'AI-Powered Automated Sanity Testing Platform';
export const APP_VERSION = version;

// Shown wherever sample data is displayed, so it is never mistaken for real results.
export const DEMO_DATA_NOTICE =
  'You are viewing demo data. These sample values will be replaced by real results once GitHub, AI test generation and test execution are connected in later phases.';
