// Lets the results CLI import the app's TypeScript as the tests do (the "@/" alias and extensionless paths), without
// the tests' other settings.
import { register } from 'node:module';

register('../../scripts/test-alias-loader.mjs', import.meta.url);
