import type { MigrationReview } from '../lib/migration-review';
import { pendingMigration } from '../lib/sync';
import { action } from './dialogs';
import { el } from './elements';
import { isDemo, library } from './library-state';
import { compareMigration } from './migration-comparison';

export function migrationPanel() {
  const element = el('section');
  let previous: MigrationReview | undefined;
  return {
    element,
    update() {
      const review = isDemo || library.sync.needsReconnect ? undefined : pendingMigration();
      if (previous === review) return;
      previous = review;
      element.replaceChildren(...(review ? [compareMigration(review, action)] : []));
    },
  };
}
