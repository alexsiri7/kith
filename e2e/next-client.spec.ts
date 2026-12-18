import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { expect, test, type Page } from '@playwright/test';
import { clientMountPath } from '../packages/server/src/client-mount.js';

const base = `${clientMountPath}/`;

async function placeEggs(
  page: Page,
  player: string,
  first: string,
  second: string,
): Promise<void> {
  await page.goto(base);
  await page.locator('#player-name').fill(player);
  await page.locator('#first-egg').fill(first);
  await page.locator('#second-egg').fill(second);
  await page.getByRole('button', { name: 'Place the eggs' }).click();
  await expect(page.locator('#two-eggs')).toBeHidden();
}

/** The `lastSeen` ms next to the saved world in the client's own IndexedDB, once a save has landed. */
function savedLastSeen(page: Page): Promise<number | undefined> {
  return page.evaluate(
    () =>
      new Promise<number | undefined>((resolve, reject) => {
        const opening = indexedDB.open('kith-next', 1);
        opening.onupgradeneeded = () =>
          opening.result.createObjectStore('worlds');
        opening.onsuccess = () => {
          const get = opening.result
            .transaction('worlds', 'readonly')
            .objectStore('worlds')
            .get('lastSeen');
          get.onsuccess = () => resolve(get.result as number | undefined);
          get.onerror = () => reject(get.error as Error);
        };
        opening.onerror = () => reject(opening.error as Error);
      }),
  );
}

test("keeps the new client's garden in the browser across a reload", async ({
  page,
}) => {
  await placeEggs(page, 'Alex', 'Pip', 'Nova');
  await expect(page.locator('#roster')).toContainText('Pip');
  await expect(page.locator('#roster')).toContainText('Nova');
  await expect.poll(() => savedLastSeen(page)).not.toBeUndefined();

  await page.reload();
  await expect(page.locator('#two-eggs')).toBeHidden();
  await expect(page.locator('#roster')).toContainText('Pip');
  await expect(page.locator('#roster')).toContainText('Nova');
});

test('catches up a multi-day skip and shows the homecoming overlay', async ({
  page,
}) => {
  await placeEggs(page, 'Alex', 'Pip', 'Nova');
  await expect.poll(() => savedLastSeen(page)).not.toBeUndefined();

  const THREE_DAYS_MS = 3 * 24 * 60 * 60 * 1000;
  // Moves the clock the new document sees forward, while the garden's own
  // `lastSeen` stays at the real time it was saved, so the reload below finds
  // the same multi-day gap a player would after closing the tab for days.
  await page.addInitScript((offsetMs) => {
    const real = Date.now;
    Date.now = () => real() + offsetMs;
  }, THREE_DAYS_MS);
  await page.reload();

  const away = page.locator('#away');
  await expect(away).toBeVisible();
  const title = await away.locator('h2').textContent();
  const hours = Number(/([\d.]+) hours/.exec(title ?? '')?.[1]);
  expect(hours).toBeGreaterThan(48);

  await away.getByRole('button').click();
  await expect(away).toBeHidden();
});

const prototypeSave = readFileSync(
  fileURLToPath(
    new URL(
      '../packages/content/src/prototype-v22.fixture.json',
      import.meta.url,
    ),
  ),
  'utf8',
);

test('imports a v2.2 prototype save into the new client, once', async ({
  page,
}) => {
  await page.addInitScript(
    (json) => localStorage.setItem('kith.world.v1', json),
    prototypeSave,
  );
  await page.goto(base);

  await expect(page.locator('#two-eggs')).toBeHidden();
  const roster = page.locator('#roster');
  await expect(roster).toContainText('Pip');
  await expect(roster).toContainText('Moss');
  await expect(roster.locator('button')).toHaveCount(2);
  await expect.poll(() => savedLastSeen(page)).not.toBeUndefined();

  // The import happens once: starting over clears the saved garden but not
  // the "already imported" marker, so a reload after it must not bring the
  // prototype's garden back.
  await page.getByRole('tab', { name: 'Time' }).click();
  page.once('dialog', (dialog) => dialog.accept());
  await page.getByRole('button', { name: 'Start over' }).click();
  await expect(page.locator('#two-eggs')).toBeVisible();
  await expect.poll(() => savedLastSeen(page)).toBeUndefined();

  await page.reload();
  await expect(page.locator('#two-eggs')).toBeVisible();
  await expect(roster.locator('button')).toHaveCount(0);
});
