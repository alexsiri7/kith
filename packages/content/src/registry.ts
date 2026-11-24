import { createRegistry } from '@kith/engine';
import { ENTITY_TYPES, NEEDS } from './entity-types.js';
import { MEANINGS } from './meanings.js';
import { ECONOMY } from './tunables.js';
import { VERBS } from './verbs.js';

/** Built at import, so invalid content stops the server at startup. */
export const registry = createRegistry({
  types: ENTITY_TYPES,
  needs: NEEDS,
  meanings: MEANINGS,
  verbs: VERBS,
  economy: ECONOMY,
});
