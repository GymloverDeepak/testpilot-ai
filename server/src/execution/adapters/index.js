// Registry of target applications that have reviewed automation. A project can
// only be executed when its application URL belongs to one of these adapters.
import saucedemo from './saucedemo.js';
import website from './website.js';

// Order matters: application-specific adapters first, the generic website checks last.
const adapters = [saucedemo, website];

/** The adapter for an application URL, or null when the target is not supported. */
export function findAdapter(applicationUrl) {
  return adapters.find((adapter) => adapter.matchesUrl(applicationUrl)) || null;
}

export const supportedTargets = () => adapters.filter((a) => !a.testOnly).map((a) => ({ id: a.id, name: a.name }));

/** Tests only: registers an extra adapter (e.g. for a local fixture site). Returns an unregister function. */
export function registerAdapterForTests(adapter) {
  adapters.unshift({ ...adapter, testOnly: true });
  return () => {
    const index = adapters.findIndex((a) => a.id === adapter.id);
    if (index >= 0) adapters.splice(index, 1);
  };
}
