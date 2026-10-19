/** Runs once before all database test files: builds (or reuses) the migrated image. */
import { ensureTemplate } from './template';

export default async function setup() {
  await ensureTemplate();
}
