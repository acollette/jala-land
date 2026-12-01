// For the tests: the facts of the land, read from the land's own file as the server reads it.
import { readFileSync } from 'node:fs';
import { setFacts } from './geo.js';

export const facts = JSON.parse(readFileSync(new URL('../../land/facts.json', import.meta.url), 'utf8'));
setFacts(facts);
