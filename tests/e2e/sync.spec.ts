import { expect, test, type Locator, type Page } from '@playwright/test';

/**
 * The device record as actually stored in IndexedDB. The screen updates a
 * moment before the write lands, and reloading inside that window aborts it —
 * so persistence checks wait for the write before reloading.
 */
async function storedDevice(page: Page): Promise<{ theme?: string; dashboardOrder?: string[] } | null> {
  return page.evaluate(async () => {
    const [info] = await indexedDB.databases();
    if (!info?.name) return null;
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open(info.name!);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    try {
      return await new Promise((resolve, reject) => {
        const req = db.transaction('device').objectStore('device').get('device');
        req.onsuccess = () => resolve(req.result ?? null);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  });
}

/**
 * End-to-end flows against the production build (vite preview).
 * The two-device test uses window.__syncTest, which pipes the real QR frame
 * codec + merge + persistence, bypassing only the camera optics.
 */

async function completeSetup(page: Page, me: string, partner: string) {
  await page.goto('.');
  await page.getByRole('button', { name: 'Set up on this phone first' }).click();
  await page.getByPlaceholder('e.g. Adam').fill(me);
  await page.getByPlaceholder('e.g. Sam').fill(partner);
  await page.getByRole('button', { name: 'Get started' }).click();
  await expect(page.getByRole('heading', { name: 'New account' })).toBeVisible();
}

async function addAccount(
  page: Page,
  name: string,
  kind: 'Credit card' | 'Loan' | 'Savings' | 'Investment' | 'Pension' | 'Junior ISA',
  balance: string | null,
  owner?: string,
) {
  await page.goto('.#/accounts/new');
  await page.getByPlaceholder('e.g. Main card, Holiday pot').fill(name);
  await page.locator('select').first().selectOption({ label: kind });
  if (owner) {
    await page.getByRole('group', { name: 'Whose is it?' }).getByRole('button', { name: owner }).click();
  }
  if (balance !== null) {
    await page.getByPlaceholder('0.00').fill(balance);
  }
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
}

async function openAccount(page: Page, name: string) {
  await page.goto('.#/accounts');
  await page.locator('.account-row', { hasText: name }).click();
  await expect(page.getByRole('heading', { name: 'Edit account' })).toBeVisible();
}

/** A wide picture, red on the left half and blue on the right. */
async function picture(page: Page) {
  const base64 = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 600;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#f00';
    c.fillRect(0, 0, 600, 600);
    c.fillStyle = '#00f';
    c.fillRect(600, 0, 600, 600);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  return { name: 'photo.png', mimeType: 'image/png', buffer: Buffer.from(base64, 'base64') };
}

async function addPhoto(page: Page) {
  await page.getByLabel('Photo file').setInputFiles(await picture(page));
  await page.getByRole('button', { name: 'Use this photo' }).click();
}

test('setup, accounts, balance updates, and dashboard progress', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '3000');
  await addAccount(page, 'Marcus Saver', 'Savings', '1000');

  // Dashboard shows both headline figures, in whole pounds
  await page.goto('.#/');
  await expect(page.locator('.big-number', { hasText: '£3,000' })).toBeVisible();
  await expect(page.locator('.big-number', { hasText: '£1,000' })).toBeVisible();

  // Pay down the card via the Accounts page's update mode
  await page.goto('.#/accounts');
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Update' })).toBeVisible();
  const cardInput = page
    .locator('.account-row', { hasText: 'Barclaycard' })
    .getByPlaceholder('0.00');
  await cardInput.fill('1500');
  await page.getByRole('button', { name: /Save 1 update/ }).click();
  // Saving goes Home to say how the two of you did, with a way to undo it.
  const checkIn = page.locator('.checkin');
  await expect(checkIn.getByRole('heading', { name: /^Our \w+ payday$/ })).toBeVisible();
  await expect(checkIn).toContainText('Nicely done');
  await expect(checkIn).toContainText('Card debt');
  await expect(checkIn).toContainText('down £1,500');
  await expect(checkIn.getByRole('button', { name: 'Undo the last update' })).toBeVisible();
  // Net worth went up, so Home celebrates it — once.
  await expect(page.locator('.checkin.celebrate .checkin-sum')).toContainText('£1,500');
  await expect(page.locator('.net-change')).toContainText('this payday');
  await expect(page.locator('.app-logo.celebrate')).toHaveCount(1);
  // The confetti appears as the count lands, then cleans up after itself.
  await expect(page.locator('canvas.confetti')).toHaveCount(1);
  await expect(page.locator('canvas.confetti')).toHaveCount(0, { timeout: 5000 });
  await page.goto('.#/accounts');
  await expect(page.locator('.account-row', { hasText: 'Barclaycard' })).toContainText('£1,500.00');

  await page.goto('.#/');
  await expect(page.getByRole('heading', { name: 'MC Bank' })).toBeVisible();
  await expect(page.locator('.subtitle', { hasText: 'Adam & Sam' })).toBeVisible();
  // Home shows whole pounds throughout.
  await expect(page.locator('.big-number', { hasText: '£1,500' })).toBeVisible();
  await expect(page.getByRole('img', { name: '50% paid off' })).toBeVisible(); // half of the £3,000 peak
  // The ring carries "paid off" on its own now; the £X-of-£Y line was a repeat.
  await expect(page.getByText(/of £3,000 paid off/)).toHaveCount(0);

  // A second change through the Update button; balances on the list are plain text
  await page.goto('.#/accounts');
  await expect(page.locator('.account-row', { hasText: 'Marcus Saver' }).getByRole('button', { name: '£1,000.00' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  await page.getByLabel('New balance for Marcus Saver').fill('1250');
  await page.getByRole('button', { name: /Save 1 update/ }).click();
  await expect(page.locator('.checkin')).toContainText('up £250');
  await page.goto('.#/accounts');
  await expect(page.locator('.account-row', { hasText: 'Marcus Saver' })).toContainText('£1,250.00');
  // The tab bar no longer has a separate Update tab.
  await expect(page.locator('.tabbar .tab')).toHaveText(['Home', 'Accounts', 'Sync', 'Settings']);

  // A loan gets its own dashboard card and stays out of the card-payoff goal
  await addAccount(page, 'Car Loan', 'Loan', '9000');
  await page.goto('.#/');
  await expect(page.locator('.dash-section', { hasText: 'Loans' }).getByText('left to clear')).toBeVisible();
  const loansCard = page.locator('.dash-section', { hasText: 'Loans' });
  await expect(loansCard.getByRole('img', { name: '0% paid off' })).toBeVisible(); // ring, like the cards'
  await expect(loansCard.locator('.big-number')).toHaveText('£9,000');
  await expect(page.locator('.dash-section', { hasText: 'Credit card debt' }).locator('.big-number')).toHaveText('£1,500'); // unchanged

  // Goals live on each account: a pay-off date for the card and the loan.
  const year = new Date().getUTCFullYear() + 1;
  for (const [name, date] of [['Barclaycard', `${year}-06-01`], ['Car Loan', `${year}-11-01`]]) {
    await page.goto('.#/accounts');
    await page.locator('.account-row', { hasText: name }).locator('.account-main').click();
    await page.getByLabel('Pay off by').fill(date);
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  }
  // Each pay-off goal shows inside its own card, not in a separate Goals card.
  await page.goto('.#/');
  const cards = page.locator('.dash-section', { hasText: 'Credit card debt' });
  const loans = page.locator('.dash-section', { hasText: 'Loans' });
  await expect(cards).toContainText(`to clear it by Jun ${year}`);
  await expect(cards).toContainText('£1,500 left');
  await expect(cards.getByRole('img', { name: 'Barclaycard: 50% paid off' })).toBeVisible();
  await expect(cards).toContainText(/£[\d,]+ a month to clear it by/);
  await expect(loans).toContainText(`to clear it by Nov ${year}`);
  await expect(page.locator('.dash-section', { hasText: 'Savings goals' })).toHaveCount(0);
});

test('second phone joins via setup and owners stay consistent (no flip)', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const phoneA = await contextA.newPage();
  const phoneB = await contextB.newPage();

  // Phone A sets up and creates accounts owned by each partner
  await completeSetup(phoneA, 'Adam', 'Sam');
  await addAccount(phoneA, 'Adam Card', 'Credit card', '3000', 'Adam');
  await addAccount(phoneA, 'Sam Card', 'Credit card', '2000', 'Sam');

  // Phone B joins instead of setting up fresh. The join path's camera can't
  // run headless, so pipe A's frames through the sync hook — the same merge
  // the ScanPanel performs — and verify the app leaves setup on its own.
  await phoneB.goto('.');
  await expect(phoneB.getByRole('button', { name: 'Join your partner’s setup' })).toBeVisible();
  const frames = await phoneA.evaluate(() => window.__syncTest.exportFrames());
  await phoneB.evaluate((f) => window.__syncTest.importFrames(f), frames);

  // B now shows A's names, and each account keeps its true owner (shown on
  // the account's edit screen).
  await expect(phoneB.locator('.subtitle', { hasText: 'Adam & Sam' })).toBeVisible();
  for (const [card, owner] of [['Adam Card', 'Adam'], ['Sam Card', 'Sam']]) {
    await phoneB.goto('.#/accounts');
    await phoneB.locator('.account-row', { hasText: card }).locator('.account-main').click();
    await expect(
      phoneB.getByRole('group', { name: 'Whose is it?' }).getByRole('button', { name: owner }),
    ).toHaveAttribute('aria-pressed', 'true');
  }

  // And the reverse pass leaves both phones on the same check code
  const framesB = await phoneB.evaluate(() => window.__syncTest.exportFrames());
  await phoneA.evaluate((f) => window.__syncTest.importFrames(f), framesB);
  const hashA = await phoneA.evaluate(() => window.__syncTest.stateHash());
  const hashB = await phoneB.evaluate(() => window.__syncTest.stateHash());
  expect(hashA).toBe(hashB);

  // Settings says the phones agree, as of that sync.
  await phoneA.goto('.#/settings');
  await expect(phoneA.locator('.sync-line')).toContainText('Same as Sam’s phone · synced just now');

  // Settings names the two of you from each phone's own side. A set up, so
  // it already knows it's Adam's; B (joined through the test hook rather than
  // the scanner) asks once, then says "You" for Sam.
  await phoneA.goto('.#/settings');
  await expect(phoneA.locator('.setting-row', { hasText: 'Your partner' }).locator('input')).toHaveValue('Sam');
  await expect(phoneA.locator('.setting-row', { hasText: /^You/ }).first().locator('input')).toHaveValue('Adam');
  await phoneB.goto('.#/settings');
  const whose = phoneB.getByRole('group', { name: 'Whose phone is this?' });
  await whose.getByRole('button', { name: 'Sam' }).click();
  await expect(phoneB.getByRole('group', { name: 'This phone is' }).getByRole('button', { name: 'Sam' })).toHaveAttribute('aria-pressed', 'true');
  await expect(phoneB.locator('.setting-row', { hasText: 'Your partner' }).locator('input')).toHaveValue('Adam');

  await contextA.close();
  await contextB.close();
});

/** A camera that sees whatever `look` last held up to it. */
async function fakeCamera(phone: Page) {
  await phone.addInitScript(() => {
    const view = document.createElement('canvas');
    view.width = view.height = 900;
    (window as unknown as { __look: (url: string) => void }).__look = (url) => {
      const img = new Image();
      img.onload = () => {
        const ctx = view.getContext('2d')!;
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, 900, 900);
        ctx.drawImage(img, 50, 50, 800, 800);
      };
      img.src = url;
    };
    navigator.mediaDevices.getUserMedia = async () => {
      view.getContext('2d')!.fillRect(0, 0, 900, 900);
      return view.captureStream(20);
    };
  });
}

/** Point one phone's camera at the other's looping codes until `seen` passes. */
async function scanFrom(camera: Page, screen: Page, seen: Locator) {
  await expect(async () => {
    const url = await screen.locator('.qr-holder canvas').evaluate((c) => (c as HTMLCanvasElement).toDataURL());
    await camera.evaluate((u) => (window as unknown as { __look: (url: string) => void }).__look(u), url);
    await expect(seen).toBeVisible({ timeout: 150 });
  }).toPass({ timeout: 30000, intervals: [50] });
}

test('the sync screens lead both phones through showing, scanning and swapping', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const phoneA = await contextA.newPage();
  const phoneB = await contextB.newPage();
  await fakeCamera(phoneA);
  await fakeCamera(phoneB);
  await completeSetup(phoneA, 'Adam', 'Sam');
  await addAccount(phoneA, 'A Card', 'Credit card', '3000');
  await completeSetup(phoneB, 'Sam', 'Adam');
  await addAccount(phoneB, 'B Card', 'Credit card', '2000');

  await phoneA.goto('.#/sync');
  await phoneA.getByRole('button', { name: 'Show my data' }).click();
  await phoneB.goto('.#/sync');
  await phoneB.getByRole('button', { name: /^Scan .* screen$/ }).click();
  await scanFrom(phoneB, phoneA, phoneB.getByRole('heading', { name: 'Now show this back' }));

  // The phone that showed first is told to scan next, and that finishes it.
  await phoneA.getByRole('button', { name: /^Now scan .* screen$/ }).click();
  await scanFrom(phoneA, phoneB, phoneA.getByRole('heading', { name: 'All synced up' }));
  await phoneB.getByRole('button', { name: /got it$/ }).click();
  await expect(phoneB.getByRole('heading', { name: 'All synced up' })).toBeVisible();
  const code = await phoneA.locator('.hash-code').textContent();
  await expect(phoneB.locator('.hash-code')).toHaveText(code!);
  await contextA.close();
  await contextB.close();
});

test('two phones converge through a full QR-frame sync round trip', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const phoneA = await contextA.newPage();
  const phoneB = await contextB.newPage();

  await completeSetup(phoneA, 'Adam', 'Sam');
  await addAccount(phoneA, 'A Card', 'Credit card', '3000');
  await completeSetup(phoneB, 'Sam', 'Adam');
  await addAccount(phoneB, 'B Card', 'Credit card', '2000');
  await addAccount(phoneB, 'B ISA', 'Investment', '5000');

  // Pass 1: A shows, B scans & merges. Pass 2: B shows the merged state, A scans.
  const framesA = await phoneA.evaluate(() => window.__syncTest.exportFrames());
  const resultB = await phoneB.evaluate((frames) => window.__syncTest.importFrames(frames), framesA);
  expect(resultB.summary.newSnapshots).toBeGreaterThanOrEqual(1);

  const framesB = await phoneB.evaluate(() => window.__syncTest.exportFrames());
  const resultA = await phoneA.evaluate((frames) => window.__syncTest.importFrames(frames), framesB);

  // Both phones now hold identical state (matching check codes)
  expect(resultA.hash).toBe(resultB.hash);
  const hashA = await phoneA.evaluate(() => window.__syncTest.stateHash());
  const hashB = await phoneB.evaluate(() => window.__syncTest.stateHash());
  expect(hashA).toBe(hashB);

  // Combined figures appear on both dashboards: £5,000 debt, £5,000 investments
  for (const phone of [phoneA, phoneB]) {
    await phone.goto('.#/');
    await phone.reload();
    await expect(phone.locator('.dash-section', { hasText: 'Credit card debt' }).locator('.big-number')).toHaveText('£5,000');
    await expect(phone.getByText('left to clear')).toBeVisible();
  }

  // Idempotent: syncing again changes nothing
  const framesA2 = await phoneA.evaluate(() => window.__syncTest.exportFrames());
  const resultB2 = await phoneB.evaluate((frames) => window.__syncTest.importFrames(frames), framesA2);
  expect(resultB2.summary.newSnapshots).toBe(0);
  expect(resultB2.hash).toBe(hashB);

  await contextA.close();
  await contextB.close();
});

test('moving an account to a new bank keeps its name and chart, and can be undone', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Main Savings', 'Savings', '1200');

  const move = async () => {
    await page.goto('.#/accounts');
    await page.locator('.account-row', { hasText: 'Main Savings' }).click();
    await page.getByRole('link', { name: /Move to a new bank/ }).click();
    await page.getByLabel('New bank or provider').fill('Chip');
    await page.getByRole('button', { name: 'Move to Chip' }).click();
  };

  // One step: the name stays, the new bank is the line under it, the balance carries over.
  await move();
  await expect(page.getByRole('status')).toContainText('Main Savings moved to Chip.');
  const row = page.locator('.account-row', { hasText: 'Main Savings' });
  await expect(row).toHaveCount(1);
  await expect(row.locator('.meta-text')).toHaveText('Chip');
  await expect(row.locator('.balance')).toHaveText('£1,200.00');

  // Undo puts it back as it was.
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(row).toHaveCount(1);
  await expect(row.locator('.meta-text')).toHaveText('Savings');
  await expect(page.getByText('Bank switches')).toBeHidden();

  // Moved again, it's listed under Bank switches with where it's been.
  await move();
  await page.getByRole('link', { name: /Bank switches/ }).click();
  await expect(page.getByText('Now at Chip')).toBeVisible();
  await expect(page.getByText('Main Savings → Chip')).toBeVisible();
});

test('an account photo: positioned, kept after a reload, carried to a new bank, and removed', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Holiday pot', 'Savings', '1200');
  const row = page.locator('.account-row', { hasText: 'Holiday pot' });
  await expect(row.locator('.avatar svg')).toBeVisible(); // the type's icon until there's a photo

  // A file that isn't a picture says so.
  await openAccount(page, 'Holiday pot');
  await page.getByLabel('Photo file').setInputFiles({ name: 'x.png', mimeType: 'image/png', buffer: Buffer.from('nope') });
  await expect(page.getByRole('alert')).toContainText('couldn’t be opened');

  // The test picture is red on the left and blue on the right: dragging right shows only red.
  await page.getByLabel('Photo file').setInputFiles(await picture(page));
  await expect(page.getByRole('button', { name: 'Finish the photo first' })).toBeDisabled();
  const box = (await page.locator('.photo-frame').boundingBox())!;
  await page.mouse.move(box.x + 60, box.y + 120);
  await page.mouse.down();
  await page.mouse.move(box.x + 230, box.y + 120, { steps: 4 });
  await page.mouse.up();
  await page.getByRole('button', { name: 'Use this photo' }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  const img = row.locator('.avatar img');
  await expect(img).toBeVisible();
  const src = (await img.getAttribute('src'))!;
  expect(src.length).toBeLessThan(15_000);
  const [red, , blue] = await img.evaluate((el: HTMLImageElement) => {
    const c = document.createElement('canvas').getContext('2d')!;
    c.drawImage(el, 0, 0);
    return [...c.getImageData(180, 96, 1, 1).data];
  });
  expect(red).toBeGreaterThan(200);
  expect(blue).toBeLessThan(60);

  // Kept after a reload, once the write has landed.
  await page.waitForTimeout(300);
  await page.reload();
  await expect(img).toHaveAttribute('src', src);

  // It follows the account to a new bank.
  await openAccount(page, 'Holiday pot');
  await page.getByRole('link', { name: /Move to a new bank/ }).click();
  await expect(page.locator('.carried')).toContainText('Its photo');
  await page.getByLabel('New bank or provider').fill('Chip');
  await page.getByRole('button', { name: 'Move to Chip' }).click();
  await expect(row.locator('.meta-text')).toHaveText('Chip');
  await expect(img).toHaveAttribute('src', src);

  // Removed: the type's icon comes back.
  await openAccount(page, 'Holiday pot');
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(row.locator('.avatar svg')).toBeVisible();
});

test('light mode is opt-in, applies live, and persists across a reload', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');

  // Dark by default
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(14, 13, 12)');

  await page.goto('.#/settings');
  await page.getByRole('button', { name: 'Light', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(238, 237, 234)');

  // Persists across a reload — it's a device preference, not just an in-memory var
  await expect.poll(async () => (await storedDevice(page))?.theme).toBe('light');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Switching back to dark works too
  await page.goto('.#/settings');
  await page.getByRole('button', { name: 'Dark', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
});

test('system mode follows the phone, live and after a reload', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await page.emulateMedia({ colorScheme: 'light' });

  await page.goto('.#/settings');
  await page.getByRole('button', { name: 'System', exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
  await expect.poll(async () => (await storedDevice(page))?.theme).toBe('system');

  // The phone switches to dark: the app follows without a reload
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

  // And it's still 'system' after a reload, resolved before the first frame
  await page.emulateMedia({ colorScheme: 'light' });
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
});

test('dashboard shows net worth, defaults to debt first, and cards are reorderable', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '1500');
  await addAccount(page, 'Marcus Saver', 'Savings', '500');

  await page.goto('.#/');
  // £500 saved − £1,500 owed = −£1,000, in whole pounds with a true minus sign
  await expect(page.locator('.net-worth')).toHaveText('−£1,000');

  const headings = page.locator('.dash-section h2');
  await expect(headings).toHaveCount(2);
  await expect(headings.nth(0)).toContainText('Credit card debt');
  await expect(headings.nth(1)).toContainText('Savings & investments');

  // Reordering lives behind "Reorder cards": no grips until then.
  await expect(page.locator('.drag-handle')).toHaveCount(0);
  await page.getByRole('button', { name: 'Reorder cards' }).click();

  // Keyboard-friendly buttons move a card one place…
  await page.getByRole('button', { name: 'Move Savings & investments up' }).click();
  await expect(headings.nth(0)).toContainText('Savings & investments');
  await page.getByRole('button', { name: 'Move Savings & investments down' }).click();
  await expect(headings.nth(0)).toContainText('Credit card debt');

  // …and the grip still drags: the savings card up above the debt card.
  const growthHandle = page.getByRole('button', { name: 'Drag to reorder Savings & investments' });
  const debtSection = page.locator('.dash-section', { hasText: 'Credit card debt' });
  const handleBox = await growthHandle.boundingBox();
  const growthBox = await debtSection.boundingBox();
  if (!handleBox || !growthBox) throw new Error('expected bounding boxes');

  // Separate awaited moves (rather than one move with `steps`) so Preact's
  // async re-render flushes between them.
  const cx = handleBox.x + handleBox.width / 2;
  await page.mouse.move(cx, handleBox.y + handleBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(cx, handleBox.y - 20);
  await page.mouse.move(cx, growthBox.y + growthBox.height / 2);
  await page.mouse.move(cx, 10);
  await page.mouse.up();

  await expect(headings.nth(0)).toContainText('Savings & investments');
  await expect(headings.nth(1)).toContainText('Credit card debt');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.dash-body')).toHaveCount(2);

  // Persists across a reload — it's a device preference, not just in-memory
  await expect.poll(async () => (await storedDevice(page))?.dashboardOrder?.[0]).toBe('growth');
  await page.reload();
  await expect(page.locator('.dash-section h2').nth(0)).toContainText('Savings & investments');
});

test('dragging one card past two others in a single motion lands correctly', async ({ page }) => {
  // The old swap-as-you-cross reorder logic only ever handled one hop per
  // pointer move; a single large motion that skipped straight past a middle
  // card (easy to do with a fast real-touch drag, much harder to reproduce
  // with a slow synthetic one) could desync the drag from the pointer. This
  // drags the top card straight past two others in one big jump.
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '1500');
  await addAccount(page, 'Marcus Saver', 'Savings', '500');
  await addAccount(page, 'Car Loan', 'Loan', '9000');

  await page.goto('.#/');
  const headings = page.locator('.dash-section h2');
  await expect(headings).toHaveCount(3);
  await expect(headings.nth(0)).toContainText('Credit card debt');
  await expect(headings.nth(1)).toContainText('Savings & investments');
  await expect(headings.nth(2)).toContainText('Loans');

  await page.getByRole('button', { name: 'Reorder cards' }).click();
  const debtHandle = page.getByRole('button', { name: 'Drag to reorder Credit card debt' });
  const loansSection = page.locator('.dash-section', { hasText: 'Loans' });
  const handleBox = await debtHandle.boundingBox();
  if (!handleBox) throw new Error('expected bounding box');

  const cx = handleBox.x + handleBox.width / 2;
  await page.mouse.move(cx, handleBox.y + handleBox.height / 2);
  await page.mouse.down();

  // All three cards collapse to bare heading rows for the duration — no
  // "card" body should be visible anywhere on the board while dragging.
  await page.mouse.move(cx, handleBox.y + 10);
  await expect(page.locator('.dash-body')).toHaveCount(0);

  const loansBox = await loansSection.boundingBox();
  if (!loansBox) throw new Error('expected bounding box');
  // One big jump straight past the debt card and into/past the loans card.
  await page.mouse.move(cx, loansBox.y + loansBox.height + 40);
  await page.mouse.up();

  await expect(headings.nth(0)).toContainText('Savings & investments');
  await expect(headings.nth(1)).toContainText('Loans');
  await expect(headings.nth(2)).toContainText('Credit card debt');
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.locator('.dash-body')).toHaveCount(3);
});

test('Trading 212 link imports daily readings and shows the day and overall change', async ({ page }) => {
  // A fake finpair-t212 Worker: yesterday's 9pm reading plus one taken today
  // (stamped when requested, so it's newer than the opening balance below).
  const yesterday = new Date(Date.now() - 86400000);
  yesterday.setUTCHours(21, 0, 0, 0);
  const reading = (at: Date, totalMinor: number) => ({
    day: at.toISOString().slice(0, 10),
    at: at.toISOString(),
    currency: 'GBP',
    totalMinor,
    costMinor: 900000,
    unrealisedMinor: totalMinor - 900000,
    final: true,
  });
  const auths: string[] = [];
  await page.route('https://t212.example/**', async (route) => {
    auths.push((await route.request().headerValue('authorization')) ?? '');
    const today = new Date();
    await route.fulfill({
      contentType: 'application/json',
      headers: { 'Access-Control-Allow-Origin': '*' },
      body: JSON.stringify({
        readings: [reading(yesterday, 1000000), reading(today, 1012050)],
        status: { ok: true, at: today.toISOString() },
      }),
    });
  });

  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Stocks ISA', 'Investment', '9500');

  await page.goto('.#/settings');
  // One-time setup lives behind Connections, which says it's not set up yet.
  const connections = page.getByRole('button', { name: /Trading 212 and reminders/ });
  await expect(connections).toContainText('Not set up');
  await connections.click();
  await page.getByLabel('Trading 212 linked account').selectOption({ label: 'Stocks ISA' });
  await page.getByPlaceholder('Paste address').fill('https://t212.example');
  await page.getByPlaceholder('Paste address').press('Tab');
  await page.getByPlaceholder('FINPAIR_TOKEN').fill('secret-token');
  await page.getByPlaceholder('FINPAIR_TOKEN').press('Tab');
  await page.getByRole('button', { name: 'Check now' }).click();
  await expect(page.getByText(/Last reading .*£10,120\.50/)).toBeVisible();
  expect(auths.at(-1)).toBe('Bearer secret-token');

  // The ISA's balance follows the latest reading, and it's marked as automatic.
  await page.goto('.#/accounts');
  const row = page.locator('.account-row', { hasText: 'Stocks ISA' });
  await expect(row).toContainText('£10,120.50');
  await expect(row.getByText('Auto')).toBeVisible();

  // Home: the move on the day (+£120.50) and the overall gain (+£1,120.50, 12.4%).
  await page.goto('.#/');
  await expect(page.locator('.t212-line')).toContainText('+£121 today');
  await expect(page.locator('.t212-line')).toContainText('+£1,121 (12.4%) overall');
});

test('pot goals on Home, 0% deal and stale-balance pills, and the Reminders section', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Wedding Fund', 'Savings', '2000');

  // Give the pot a goal from its edit screen.
  await page.goto('.#/accounts');
  await page.locator('.account-row', { hasText: 'Wedding Fund' }).locator('.account-main').click();
  await expect(page.getByRole('heading', { name: 'Edit account' })).toBeVisible();
  await page.getByPlaceholder('No goal').fill('10000');
  const nextYear = new Date().getUTCFullYear() + 1;
  await page.getByLabel('Reach the goal by', { exact: true }).fill(`${nextYear}-06-01`);
  // Amount and date share the row: neither overlaps, nor spills out of the card.
  const amountBox = (await page.getByLabel('Goal amount').boundingBox())!;
  const dateBox = (await page.getByLabel('Reach the goal by', { exact: true }).boundingBox())!;
  const cardBox = (await page.locator('.card').first().boundingBox())!;
  expect(dateBox.width).toBeGreaterThan(150);
  expect(dateBox.y >= amountBox.y + amountBox.height || dateBox.x >= amountBox.x + amountBox.width).toBe(true);
  expect(dateBox.x + dateBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
  await page.getByRole('button', { name: 'Save changes' }).click();
  // Saving returns to Accounts once stored — wait for that before moving on.
  await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();

  await page.goto('.#/');
  // Savings goals sit in the savings card, with the money they're saved from.
  const goals = page.locator('.dash-section', { hasText: 'Savings & investments' });
  await expect(goals).toContainText('Wedding Fund');
  await expect(goals).toContainText('£2,000 of £10,000');
  // The figures above say how far there is to go; the note says the monthly ask.
  await expect(goals).toContainText(/£[\d,]+ a month/);
  await expect(goals).toContainText(`to reach it by Jun ${nextYear}`);
  await expect(goals.getByRole('img', { name: 'Wedding Fund: 20% of goal' })).toBeVisible();

  // A card with a 0% deal shows when it ends.
  await page.goto('.#/accounts/new');
  await page.getByPlaceholder('e.g. Main card, Holiday pot').fill('M&S Card');
  await page.locator('select').first().selectOption({ label: 'Credit card' });
  await page.getByLabel('0% deal ends').fill(`${nextYear}-03-01`);
  await page.getByPlaceholder('0.00').fill('800');
  await page.getByRole('button', { name: 'Add account' }).click();
  await expect(page.locator('.account-row', { hasText: 'M&S Card' })).toContainText(`0% until 1 Mar ${nextYear}`);

  // Six weeks on, balances that haven't been updated are flagged.
  await page.clock.install({ time: new Date(Date.now() + 42 * 86400000) });
  await page.reload();
  await expect(page.locator('.account-row', { hasText: 'Wedding Fund' })).toContainText('Updated 42 days ago');

  // Reminders need the Worker set up first.
  await page.goto('.#/settings');
  await page.getByRole('button', { name: /Trading 212 and reminders/ }).click();
  const toggle = page.getByRole('switch', { name: 'Notifications on this phone' });
  await expect(toggle).toBeDisabled();
  await expect(page.getByText(/Add the Worker address and token above first/)).toBeVisible();
  await page.getByPlaceholder('Paste address').fill('https://t212.example');
  await page.getByPlaceholder('Paste address').press('Tab');
  await page.getByPlaceholder('FINPAIR_TOKEN').fill('tok');
  await page.getByPlaceholder('FINPAIR_TOKEN').press('Tab');
  await expect(toggle).toBeEnabled();
});

test('charts: a swipe scrolls, a press-and-hold reads out a day with a vibration', async ({ browser }) => {
  const context = await browser.newContext({ hasTouch: true, viewport: { width: 390, height: 600 } });
  const page = await context.newPage();
  // Record vibrations instead of (not) buzzing the headless browser.
  await page.addInitScript(() => {
    (window as unknown as { __buzz: number[] }).__buzz = [];
    navigator.vibrate = ((p: unknown) => {
      (window as unknown as { __buzz: unknown[] }).__buzz.push(p);
      return true;
    }) as Navigator['vibrate'];
  });
  // Two readings a few days apart, so the savings chart has a line to read.
  // (setFixedTime pins the date but leaves timers — the hold delay — running.)
  await page.clock.setFixedTime(new Date(Date.now() - 3 * 86400000));
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Marcus Saver', 'Savings', '500');
  await page.clock.setFixedTime(new Date());
  await page.goto('.#/update');
  await page.locator('.account-row', { hasText: 'Marcus Saver' }).getByPlaceholder('0.00').fill('900');
  await page.getByRole('button', { name: /Save 1 update/ }).click();
  await page.goto('.#/');

  const svg = page.locator('.dash-section', { hasText: 'Savings & investments' }).locator('.chart svg');
  const tooltip = page.locator('.dash-section', { hasText: 'Savings & investments' }).locator('.chart-tooltip');
  await expect(svg).toBeVisible();
  const box = (await svg.boundingBox())!;
  const at = (fx: number) => ({ x: box.x + box.width * fx, y: box.y + box.height / 2 });

  /** Fire a touch event at the chart; returns false if the page cancelled it. */
  const touch = (type: string, p: { x: number; y: number } | null) =>
    svg.evaluate(
      (el, { type, p }) => {
        const t = p ? [new Touch({ identifier: 1, target: el, clientX: p.x, clientY: p.y })] : [];
        const changed = p ? t : [new Touch({ identifier: 1, target: el, clientX: 0, clientY: 0 })];
        return el.dispatchEvent(
          new TouchEvent(type, { touches: t, targetTouches: t, changedTouches: changed, bubbles: true, cancelable: true }),
        );
      },
      { type, p },
    );
  const buzzes = () => page.evaluate(() => (window as unknown as { __buzz: unknown[] }).__buzz.length);

  // A quick swipe: moves well past the slop before the hold time — no read-out, no buzz,
  // and the move isn't cancelled (so the page scrolls).
  await touch('touchstart', at(0.5));
  expect(await touch('touchmove', { x: at(0.5).x, y: at(0.5).y - 40 })).toBe(true);
  await page.waitForTimeout(400);
  await touch('touchend', null);
  await expect(tooltip).toHaveCount(0); // no readout until a day is picked
  expect(await buzzes()).toBe(0);

  // Press and hold: after the hold time the day is read out and it buzzes once.
  await touch('touchstart', at(0.1));
  await page.waitForTimeout(400);
  await expect(tooltip).toContainText('£500.00');
  expect(await buzzes()).toBe(1);
  // Sliding now moves along the line and keeps the page from scrolling.
  expect(await touch('touchmove', at(0.98))).toBe(false);
  await expect(tooltip).toContainText('£900.00');
  // Lifting the finger clears it.
  await touch('touchend', null);
  await expect(tooltip).toHaveCount(0); // no readout until a day is picked
  await context.close();
});

test('payday update: mistypes are caught, drafts survive a reload, and a check-in can be undone', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '1800');

  await page.goto('.#/accounts');
  await page.getByRole('button', { name: 'Update', exact: true }).click();
  const input = page.getByLabel('New balance for Barclaycard');

  // Tapping in selects the old figure, so typing replaces it.
  await input.click();
  await expect.poll(() => input.evaluate((el: HTMLInputElement) => [el.selectionStart, el.selectionEnd])).toEqual([0, 4]);

  // A malformed amount says so in words and blocks saving.
  await input.fill('12a');
  await expect(page.getByText(/Not a valid amount\. Use numbers only/)).toBeVisible();
  await expect(input).toHaveAttribute('aria-invalid', 'true');
  await expect(page.getByRole('button', { name: 'Fix the amount in red first' })).toBeDisabled();

  // An extra zero gets a gentle double-check, but can still be saved.
  await input.fill('18000');
  await expect(page.locator('.row-warn')).toHaveText('£18,000.00? It was £1,800.00');
  // …and pressing Save first asks for a second look, listing just that row.
  const save = page.locator('.sticky-action > .btn-primary');
  await expect(save).toHaveText('Save 1 update · 1 to double-check');
  await save.click();
  await expect(page.getByRole('alert')).toContainText('Double-check before saving');
  await expect(page.getByRole('alert')).toContainText('Barclaycard£18,000.00 · was £1,800.00');
  await expect(save).toHaveText('Save anyway');

  // A sensible figure survives the app being reloaded mid-update.
  await input.fill('1600');
  await page.reload();
  await expect(page.getByLabel('New balance for Barclaycard')).toHaveValue('1600');
  await page.getByRole('button', { name: /Save 1 update/ }).click();

  const checkIn = page.locator('.checkin');
  await expect(checkIn).toContainText('down £200');
  // The debt going down raised net worth: £1,800 owed → £1,600.
  await expect(page.locator('.net-worth')).toContainText('−£1,600');
  await checkIn.getByRole('button', { name: 'Undo the last update' }).click();
  await expect(checkIn.getByRole('heading', { name: 'Update undone' })).toBeVisible();
  // Undo puts the headline back too: no stale figure or gain left on screen.
  await expect(page.locator('.net-worth')).toContainText('−£1,800');
  await expect(page.locator('.net-worth')).not.toContainText('−£1,600');
  await expect(page.locator('.checkin.celebrate .checkin-sum')).toHaveCount(0);
  // A slip, though: it can be put back, without celebrating again.
  await checkIn.getByRole('button', { name: 'Put it back' }).click();
  await expect(checkIn).toContainText('down £200');
  await expect(page.locator('.net-worth')).toContainText('−£1,600');
  await expect(page.locator('canvas.confetti')).toHaveCount(0);
  await checkIn.getByRole('button', { name: 'Undo the last update' }).click();
  await expect(checkIn.getByRole('heading', { name: 'Update undone' })).toBeVisible();
  await page.goto('.#/accounts');
  await expect(page.locator('.account-row', { hasText: 'Barclaycard' })).toContainText('£1,800.00');
});

test('the partner who did not do the update sees it too, after syncing', async ({ browser }) => {
  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  const phoneA = await contextA.newPage();
  const phoneB = await contextB.newPage();

  // Adam's phone sets up (so it knows it's Adam's) and does a payday update.
  await completeSetup(phoneA, 'Adam', 'Sam');
  await addAccount(phoneA, 'Barclaycard', 'Credit card', '3000');
  await phoneA.goto('.#/update');
  await phoneA.getByLabel('New balance for Barclaycard').fill('2600');
  await phoneA.getByRole('button', { name: /Save 1 update/ }).click();
  await expect(phoneA.locator('.checkin')).toContainText(/Nicely done( so far)? · /);

  // Sam's phone joins and syncs: the same payday summary (never saying who
  // did it), celebrating once (net worth went up), but with no Undo — that's
  // Adam's to take back.
  await phoneB.goto('.');
  await expect(phoneB.getByRole('button', { name: 'Join your partner’s setup' })).toBeVisible();
  const frames = await phoneA.evaluate(() => window.__syncTest.exportFrames());
  await phoneB.evaluate((f) => window.__syncTest.importFrames(f), frames);
  await phoneB.goto('.#/');
  const card = phoneB.locator('.checkin');
  await expect(card.getByRole('heading', { name: /^Our \w+ payday$/ })).toBeVisible();
  await expect(card).toContainText(/Nicely done( so far)? · /);
  await expect(card).not.toContainText('updated');
  await expect(card).toContainText('down £400');
  await expect(card.getByRole('button', { name: 'Undo the last update' })).toHaveCount(0);
  await expect(phoneB.locator('.checkin.celebrate .checkin-sum')).toContainText('£400');
  await expect(phoneB.locator('.net-change')).toContainText('this payday');

  // It survives the app being reopened, without celebrating again, and
  // stays: the payday summary isn't dismissed.
  await phoneB.reload();
  await expect(phoneB.locator('.checkin')).toContainText(/Nicely done( so far)? · /);
  await phoneB.waitForTimeout(2500);
  await expect(phoneB.locator('.checkin.celebrate')).toHaveCount(0);
  await expect(phoneB.locator('.checkin').getByRole('button', { name: 'Dismiss' })).toHaveCount(0);

  await contextA.close();
  await contextB.close();
});

test('automatic sync: after one QR handshake, updates reach the other phone through the Worker', async ({ browser }) => {
  // A fake Worker shared by both phones: one encrypted slot per phone, plus a
  // record of any "your partner updated" notification it was asked to send.
  const slots = new Map<string, { deviceId: string; at: string; iv: string; data: string }>();
  const notices: { title: string }[] = [];
  const fakeWorker = async (route: import('@playwright/test').Route) => {
    const req = route.request();
    const headers = { 'Access-Control-Allow-Origin': '*', 'Content-Type': 'application/json' };
    if (req.method() === 'POST' && req.url().endsWith('/relay')) {
      const body = req.postDataJSON() as { slot: { deviceId: string; at: string; iv: string; data: string }; notify?: { title: string } };
      slots.set(body.slot.deviceId, body.slot);
      if (body.notify) notices.push(body.notify);
      return route.fulfill({ headers, body: JSON.stringify({ ok: true, notified: body.notify ? 1 : 0 }) });
    }
    if (req.method() === 'GET' && /\/relay\?channel=[0-9a-f]{32}$/.test(req.url())) {
      return route.fulfill({ headers, body: JSON.stringify({ slots: [...slots.values()] }) });
    }
    return route.fulfill({ headers, status: 404, body: '{"error":"Not found."}' });
  };

  const contextA = await browser.newContext();
  const contextB = await browser.newContext();
  await contextA.route('https://relay.example/**', fakeWorker);
  await contextB.route('https://relay.example/**', fakeWorker);
  const phoneA = await contextA.newPage();
  const phoneB = await contextB.newPage();

  // Adam sets up, adds a card and points MC Bank at the Worker.
  await completeSetup(phoneA, 'Adam', 'Sam');
  await addAccount(phoneA, 'Barclaycard', 'Credit card', '3000');
  await phoneA.goto('.#/settings');
  await phoneA.getByRole('button', { name: /Trading 212 and reminders/ }).click();
  await phoneA.getByPlaceholder('Paste address').fill('https://relay.example');
  await phoneA.getByPlaceholder('Paste address').press('Tab');
  await phoneA.getByPlaceholder('FINPAIR_TOKEN').fill('secret-token');
  await phoneA.getByPlaceholder('FINPAIR_TOKEN').press('Tab');

  // Before linking, the Sync tab says what's needed.
  await phoneA.goto('.#/sync');
  await expect(phoneA.getByText('Sync once by QR code below to link the two phones.')).toBeVisible();

  // One QR sync each way: Sam's phone joins, and the phones swap the key.
  await phoneB.goto('.');
  await expect(phoneB.getByRole('button', { name: 'Join your partner’s setup' })).toBeVisible();
  await phoneB.evaluate((f) => window.__syncTest.importFrames(f), await phoneA.evaluate(() => window.__syncTest.exportFrames()));
  await phoneA.evaluate((f) => window.__syncTest.importFrames(f), await phoneB.evaluate(() => window.__syncTest.exportFrames()));
  await phoneA.reload();
  await expect(phoneA.getByRole('switch', { name: 'Automatic sync on this phone' })).toHaveAttribute('aria-checked', 'true');

  // Adam does a payday update: it goes straight up, with a note for Sam.
  await phoneA.goto('.#/update');
  await phoneA.getByLabel('New balance for Barclaycard').fill('2600');
  await phoneA.getByRole('button', { name: /Save 1 update/ }).click();
  await expect.poll(() => notices.map((n) => n.title)).toContain('Adam just updated the balances');
  // The Worker only ever holds ciphertext.
  for (const slot of slots.values()) expect(slot.data).not.toMatch(/Barclaycard|2600|260000/);

  // Sam just opens MC Bank: no QR codes, and Home tells the story.
  await phoneB.goto('.#/');
  await phoneB.reload();
  const card = phoneB.locator('.checkin');
  await expect(card).toContainText(/Nicely done( so far)? · /);
  await expect(card).toContainText('down £400');
  await expect(phoneB.locator('.dash-section', { hasText: 'Credit card debt' }).locator('.big-number')).toHaveText('£2,600');

  // …and Sam's phone publishes its merged copy back, so the two agree —
  // which Adam's Home then says, once it has seen Sam's copy.
  await expect.poll(() => slots.size, { timeout: 10000 }).toBe(2);
  await phoneA.goto('.#/settings');
  await phoneA.reload();
  await expect(phoneA.locator('.sync-line')).toContainText('Same on Sam’s phone', { timeout: 10000 });
  await phoneB.goto('.#/sync');
  await expect(phoneB.getByText(/On · checked/)).toBeVisible();

  // A photo reaches the other phone the same way…
  const framesBefore = (await phoneA.evaluate(() => window.__syncTest.exportFrames())).length;
  await openAccount(phoneA, 'Barclaycard');
  await addPhoto(phoneA);
  await phoneA.getByRole('button', { name: 'Save changes' }).click();
  const photoA = await phoneA.locator('.account-row .avatar img').getAttribute('src');
  const pushed = [...slots.values()].map((s) => s.at).sort().pop()!;
  await expect.poll(() => [...slots.values()].some((s) => s.at > pushed), { timeout: 10000 }).toBe(true);
  await phoneB.goto('.#/accounts');
  await phoneB.reload();
  await expect(phoneB.locator('.account-row .avatar img')).toHaveAttribute('src', photoA!);
  // …but not in the QR codes, and the check codes still match without it.
  expect((await phoneA.evaluate(() => window.__syncTest.exportFrames())).length).toBeLessThanOrEqual(framesBefore + 1);
  expect(await phoneA.evaluate(() => window.__syncTest.stateHash())).toBe(await phoneB.evaluate(() => window.__syncTest.stateHash()));

  await contextA.close();
  await contextB.close();
});

test('a month that went the wrong way: the cards agree with the check-in, in plain grey', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '1000');
  await addAccount(page, 'Marcus Saver', 'Savings', '500');
  await page.goto('.#/update');
  await page.getByLabel('New balance for Barclaycard').fill('1300');
  await page.getByRole('button', { name: /Save 1 update/ }).click();

  await expect(page.locator('.checkin')).toContainText('up £300');
  // The debt card reports the same move over the same window — not a
  // 30-day figure that could say something different — and not in teal.
  const cards = page.locator('.dash-section', { hasText: 'Credit card debt' });
  await expect(cards.locator('.debt-change')).toContainText('£300');
  await expect(cards.locator('.debt-change')).toContainText('this payday');
  await expect(cards.locator('.delta')).toHaveClass(/delta-flat/);
  // Savings didn't move in this update, so no chip at all.
  await expect(page.locator('.dash-section', { hasText: 'Savings & investments' }).locator('.delta')).toHaveCount(0);
  // Not synced yet: Settings says so, with a way to fix it.
  await page.goto('.#/settings');
  await expect(page.locator('.sync-line')).toContainText('Not synced with');
  await expect(page.locator('.sync-line')).toHaveAttribute('href', '#/sync');
});

test('a pension and a Junior ISA: their own cards and lines, never in net worth', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Marcus Saver', 'Savings', '1000');
  await addAccount(page, 'Private Pension', 'Pension', '40000');
  await addAccount(page, "Ellie's Junior ISA", 'Junior ISA', '4800');

  // Accounts keeps them in their own groups.
  await page.goto('.#/accounts');
  await expect(page.locator('.group-label', { hasText: 'Pensions' })).toBeVisible();
  await expect(page.locator('.group-label', { hasText: 'Junior ISAs' })).toBeVisible();

  // Home: net worth is still just the couple's money; the pension and the ISA
  // share one compact "Held apart" card, a row each.
  await page.goto('.#/');
  await expect(page.locator('.net-worth')).toHaveText('£1,000');
  const held = page.locator('.dash-section', { hasText: 'Held apart' });
  await expect(held.locator('.held-rows-note')).toHaveText('Not in net worth.');
  await expect(held.locator('.held-row')).toHaveCount(2);
  await expect(held.locator('.held-row', { hasText: 'Private Pension' })).toContainText('£40,000');
  await expect(held.locator('.held-row', { hasText: "Ellie's Junior ISA" })).toContainText('£4,800');

  // A row opens that account's own page.
  await held.locator('.held-row', { hasText: "Ellie's Junior ISA" }).click();
  await expect(page.locator('h1')).toHaveText("Ellie's Junior ISA");
  await expect(page.locator('.big-number')).toHaveText('£4,800');
  await expect(page.locator('.tab.active')).toHaveText('Home');

  // A payday update gives them their own lines and first-time milestones,
  // without changing whether the month counts as 'Nicely done'.
  await page.goto('.#/update');
  await page.getByLabel('New balance for Private Pension').fill('46000');
  await page.getByLabel("New balance for Ellie's Junior ISA").fill('5100');
  await page.getByRole('button', { name: /Save 2 updates/ }).click();
  const card = page.locator('.checkin');
  await expect(card).toContainText('Pensionup £6,000');
  await expect(card).toContainText("Ellie's Junior ISAup £300");
  await expect(card).toContainText("Ellie's Junior ISA over £5,000 for the first time");
  // "Nicely done" is about the couple's own money, which didn't move.
  await expect(card).toContainText(/Updated( so far)? · /);
  await expect(card).not.toContainText('Nicely done');
  await expect(page.locator('.net-worth')).toContainText('£1,000');
});

test('two pensions make one pot: together now, and together for retirement', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'First SIPP', 'Pension', '40000');
  await page.goto('.#/');
  await expect(page.locator('.held-row')).toHaveCount(1); // one pension isn't a pot

  await addAccount(page, 'Second SIPP', 'Pension', '10000');
  await page.goto('.#/');
  // The total stands over its parts, rather than being a third row.
  const row = page.locator('.pot-total');
  await expect(row).toContainText('£50,000');
  await expect(page.locator('.pot-members .held-row')).toHaveCount(2);
  await expect(page.locator('.held-row')).toHaveCount(2);
  await expect(row).not.toContainText('About');

  // A Junior ISA has nothing to do with it: that stays in a card of its own.
  await addAccount(page, "Ellie's Junior ISA", 'Junior ISA', '4800');
  await page.goto('.#/');
  const cards = page.locator('.dash-section', { hasText: 'not in net worth' });
  await expect(cards.locator('h2')).toHaveText(['Our pension pot', 'Junior ISA']);
  await expect(cards.nth(0).locator('.held-row')).toHaveCount(2);
  await expect(cards.nth(1).locator('.held-row')).toHaveCount(1);
  await row.click();
  await expect(page.locator('h1')).toHaveText('Our pension pot');
  await expect(page.locator('.big-number')).toHaveText('£50,000');
  const pounds = async (l: import('@playwright/test').Locator) =>
    (await l.allInnerTexts()).map((t) => Number(t.replace(/[^0-9]/g, '')));
  // So far: what each pension holds today.
  expect(await pounds(page.locator('.pot-parts .num'))).toEqual([40000, 10000]);

  // It waits for both dates of birth rather than leaving one out of the total.
  await page.getByRole('button', { name: 'Looking ahead' }).click();
  for (const name of ['First SIPP', 'Second SIPP']) {
    await page.locator('.ahead-empty').getByRole('button', { name }).click();
    await page.getByLabel('Date of birth').fill(name === 'First SIPP' ? '1990-05-17' : '1992-05-17');
    await page.getByRole('button', { name: 'Save changes' }).click();
    // Saved, and back on the pot, still looking ahead.
    await expect(page.locator('h1')).toHaveText('Our pension pot');
    await expect(page.getByRole('button', { name: 'Looking ahead' })).toHaveAttribute('aria-pressed', 'true');
  }
  await expect(page.locator('.ahead-sub')).toContainText('by 17 May 2058');
  const [total] = await pounds(page.locator('.ahead-figure .num'));
  const parts = await pounds(page.locator('.pot-parts .num'));
  expect(parts).toHaveLength(2);
  expect(parts[0] + parts[1]).toBe(total);
  // …and each part is the figure on that pension's own page, a tap away.
  for (const [i, name] of ['First SIPP', 'Second SIPP'].entries()) {
    await page.locator('.pot-parts').getByRole('link', { name }).click();
    await expect(page.locator('h1')).toHaveText(name);
    expect(await pounds(page.locator('.ahead-figure .num'))).toEqual([parts[i]]);
    await page.getByRole('button', { name: 'Our pension pot' }).click();
    await expect(page.locator('h1')).toHaveText('Our pension pot');
  }
  await page.goto('.#/');
  await expect(row).toContainText('at retirement');
  await expect(page.locator('.held-rows-note')).toHaveText(['Not in net worth.', 'Not in net worth.']);
});

test('a page opens at its top, and going back returns to your place', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 600 });
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Marcus Saver', 'Savings', '1000');
  await addAccount(page, 'Barclaycard', 'Credit card', '900');
  await addAccount(page, 'Private Pension', 'Pension', '40000');
  await page.goto('.#/');
  const row = page.locator('.held-row');
  await row.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const place = await page.evaluate(() => window.scrollY);
  expect(place).toBeGreaterThan(200);
  const y = () => page.evaluate(() => window.scrollY);

  for (const back of ['button', 'gesture']) {
    // Tapping the tab you're on doesn't make it lose track.
    await page.locator('.tab', { hasText: 'Home' }).click();
    await row.click();
    await expect(page.locator('h1')).toHaveText('Private Pension');
    expect(await y()).toBe(0);
    // Editing opens at the top of the form, and Cancel leads back here.
    await page.evaluate(() => window.scrollTo(0, 9999));
    await page.getByRole('button', { name: 'Edit account' }).click();
    await expect(page.locator('h1')).toHaveText('Edit account');
    expect(await y()).toBe(0);
    await page.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('h1')).toHaveText('Private Pension');

    if (back === 'button') await page.getByRole('button', { name: 'Home' }).click();
    else await page.goBack();
    await expect(row).toBeVisible();
    await expect.poll(y).toBe(place);
  }
});

test('a date of birth is set once: from a pension or in Settings, for all of that person’s pensions', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  for (const name of ['SIPP', 'Work pension']) {
    await addAccount(page, name, 'Pension', '20000');
    await openAccount(page, name);
    await page.getByRole('group', { name: 'Whose is it?' }).getByRole('button', { name: 'Adam' }).click();
    if (name === 'SIPP') await page.getByLabel('Adam’s date of birth', { exact: true }).fill('1990-05-17');
    // The second one already knows.
    else await expect(page.locator('.person-line')).toHaveText('Born 17 May 1990, retiring at 66');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByRole('heading', { name: 'Accounts' })).toBeVisible();
  }
  // Each pension's page shows the age its prediction runs to.
  const expectAge = async (text: string) => {
    for (const name of ['SIPP', 'Work pension']) {
      await page.goto('.#/');
      await page.locator('.pot-members').getByRole('link', { name }).click();
      await page.getByRole('button', { name: 'Looking ahead' }).click();
      await expect(page.locator('.ahead-figure')).toContainText(text);
    }
  };
  await expectAge('at 66');

  // Settings has it too; a new retirement age there moves both.
  await page.goto('.#/settings');
  await expect(page.getByLabel('Your date of birth', { exact: true })).toHaveValue('1990-05-17');
  const age = page.getByRole('slider', { name: 'Your retirement age' });
  await expect(age).toHaveAttribute('aria-valuetext', '66, in 2056');
  // Turned by scrolling, it stops on a whole age; tapping one turns to it.
  await age.hover();
  await page.mouse.wheel(150, 0);
  await expect(age).toHaveAttribute('aria-valuenow', '69');
  await age.getByText('67', { exact: true }).click();
  await expect(age).toHaveAttribute('aria-valuenow', '67');
  await age.press('ArrowRight');
  await expect(age).toHaveAttribute('aria-valuetext', '68, in 2058');
  await expectAge('at 68');

  // Cleared in Settings, it's gone everywhere.
  await page.goto('.#/settings');
  await page.getByRole('button', { name: 'Clear your date of birth' }).click();
  await expect(page.getByLabel('Your date of birth', { exact: true })).toHaveValue('');
  await page.goto('.#/held/pensions?view=ahead');
  await expect(page.locator('.ahead-empty button')).toHaveCount(2);
  await expect(page.locator('.ahead-figure')).toHaveCount(0);
});

test('the payday summary: every update in the window adds up, then it goes once payday is over', async ({ page }) => {
  // Paydays left at the default (the day before the last working day), so
  // November's window is Fri 27 Nov – Wed 2 Dec. The phone's clock starts on payday.
  await page.clock.install({ time: new Date('2026-11-27T12:00:00') });
  await completeSetup(page, 'Adam', 'Sam');
  const early = '2026-11-02T12:00:00.000Z';
  const acc = (id: string, name: string, kind: string) => ({
    id, name, kind, institution: '', owner: 'joint', archived: false, createdAt: early, updatedAt: early, updatedBy: 'seed',
  });
  const snap = (accountId: string, balance: number) => ({
    id: `seed-${accountId}`, accountId, balance, at: '2026-11-05T12:00:00.000Z', deviceId: 'seed', createdAt: '2026-11-05T12:00:00.000Z',
  });
  await page.evaluate(
    (p) => window.__syncTest.importPayload(p as never),
    {
      v: 1,
      deviceId: 'seed',
      sentAt: early,
      settings: { id: 'settings', partnerAName: 'Adam', partnerBName: 'Sam', currency: 'GBP', debtBaselineMinor: null, updatedAt: '2000-01-01T00:00:00.000Z', updatedBy: 'seed' },
      accounts: [acc('card', 'Barclaycard', 'credit_card'), acc('saver', 'Marcus Saver', 'savings')],
      aliases: [],
      snapshots: [snap('card', 1000_00), snap('saver', 500_00)],
      voids: [],
    },
  );

  // Payday, nothing saved yet: opening the app, payday takes over the screen…
  await page.goto('.#/');
  await page.reload();
  const moment = page.getByRole('dialog', { name: 'It’s payday!' });
  await expect(moment).toBeVisible();
  await moment.getByRole('button', { name: 'Not now' }).click();
  await expect(moment).toHaveCount(0);
  await expect(page.locator('.home-card.payday .payday-mark')).toBeVisible();
  // …once, leaving the nudge.
  await page.reload();
  await expect(page.locator('.splash')).toHaveCount(0);
  await expect(page.locator('.payday-moment')).toHaveCount(0);
  await expect(page.locator('.home-card.payday')).toContainText('It’s payday');
  await expect(page.locator('.home-card.payday .gilt.lit')).toHaveCount(1);
  await expect(page.locator('.month-verdict')).toHaveCount(0);

  // Two saves on payday add up into one summary.
  await page.goto('.#/update');
  await page.getByLabel('New balance for Barclaycard').fill('800');
  await page.getByRole('button', { name: /Save 1 update/ }).click();
  await expect(page.locator('.checkin')).toContainText('down £200');
  await page.goto('.#/update');
  await page.getByLabel('New balance for Marcus Saver').fill('650');
  await page.getByRole('button', { name: /Save 1 update/ }).click();
  const card = page.locator('.checkin');
  await expect(card).toContainText('Nicely done so far · 27 Nov – 2 Dec');
  await expect(card.getByRole('heading')).toHaveText('Our November payday');
  await expect(card).not.toContainText('Adam & Sam'); // the names are at the top of Home already
  await expect(card).toContainText('down £200');
  // …and a total: £200 off the card and £150 saved.
  await expect(card.locator('.checkin-total')).toContainText('up £350');
  await expect(page.locator('.net-change')).toContainText('£350'); // the same figure beside net worth
  // Taking back one of the two says so, and can be reversed.
  await card.getByRole('button', { name: 'Undo the last update' }).click();
  await expect(card.locator('.checkin-total')).toContainText('up £200');
  await expect(page.locator('.toast')).toContainText('Update undone.');
  await page.locator('.toast').getByRole('button', { name: 'Put it back' }).click();
  await expect(card.locator('.checkin-total')).toContainText('up £350');
  await expect(card).toContainText('up £150');
  // The buttons' tap areas (48px tall) don't overlap, even on a narrow phone.
  for (const width of [320, 360, 390]) {
    await page.setViewportSize({ width, height: 800 });
    const add = (await card.getByRole('button', { name: 'Add more' }).boundingBox())!;
    const undo = (await card.getByRole('button', { name: 'Undo the last update' }).boundingBox())!;
    expect(undo.x >= add.x + add.width + 8 || undo.y >= add.y + add.height + 14).toBe(true);
  }
  await expect(page.locator('.month-verdict')).toHaveCount(0);

  // A fortnight on, payday is over: the summary has gone, leaving its total
  // beside net worth, and a mid-month update is counted from there.
  await page.clock.setSystemTime(new Date('2026-12-10T12:00:00'));
  await page.goto('.#/update');
  await page.getByLabel('New balance for Barclaycard').fill('700');
  await page.getByRole('button', { name: /Save 1 update/ }).click();
  await expect(page.locator('.hero-note')).toContainText('10 Dec');
  await expect(card).toHaveCount(0);
  await expect(page.locator('.payday-result')).toHaveText('Our November payday: up £350');
  await expect(page.locator('.month-verdict').last()).toHaveText('Since then: card debt down £100');

  // The next payday takes over again, and leads straight to the update.
  await page.clock.setSystemTime(new Date('2026-12-31T12:00:00'));
  await page.reload();
  await page.getByRole('dialog', { name: 'Payday’s here!' }).getByRole('button', { name: 'Update balances' }).click();
  await expect(page.getByRole('heading', { name: 'Update', exact: true })).toBeVisible();
  await expect(page.locator('.payday-moment')).toHaveCount(0);
  await page.getByLabel('New balance for Barclaycard').fill('600'); // nothing left in the way
});

test('a payday that went backwards isn’t “nicely done”, whatever its milestones', async ({ page }) => {
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '1000');
  await addAccount(page, 'Marcus Saver', 'Savings', '5000');
  await page.goto('.#/update');
  await page.getByLabel('New balance for Barclaycard').fill('950');
  await page.getByLabel('New balance for Marcus Saver').fill('4400');
  await page.getByRole('button', { name: /Save 2 updates/ }).click();
  const card = page.locator('.checkin');
  await expect(card).toContainText(/Updated( so far)? · /);
  await expect(card).not.toContainText('Nicely done');
  await expect(card.locator('.checkin-total')).toContainText('down £550');
  await expect(card.locator('.milestones')).toContainText('Lowest card debt yet');
  await expect(card.locator('.positive')).toHaveCount(0);
  await expect(card.locator('.gilt')).toHaveCount(0); // nor is it edged in gold
});

test('backups: Settings asks for one once there is history, saving it clears the ask, and it restores on a new phone', async ({
  browser,
}) => {
  const contextA = await browser.newContext({ acceptDownloads: true });
  // The share sheet isn't there in a test browser; make sure the download path runs.
  await contextA.addInitScript(() => {
    Object.defineProperty(navigator, 'canShare', { value: undefined });
  });
  const page = await contextA.newPage();
  await completeSetup(page, 'Adam', 'Sam');
  await addAccount(page, 'Barclaycard', 'Credit card', '1800');

  // A brand-new phone isn't nagged straight away.
  await page.goto('.#/settings');
  await expect(page.locator('.sync-line')).toBeVisible();
  const nudge = page.getByRole('button', { name: /No backup/ });
  await expect(nudge).toHaveCount(0);

  // Bring in two months of older history from a backup file.
  const daysAgo = (n: number) => new Date(Date.now() - n * 86400000).toISOString();
  const stamp = { updatedAt: daysAgo(60), updatedBy: 'old-phone' };
  const older = {
    v: 1,
    deviceId: 'old-phone',
    sentAt: daysAgo(60),
    settings: { id: 'settings', partnerAName: 'Adam', partnerBName: 'Sam', currency: 'GBP', debtBaselineMinor: null, ...stamp },
    accounts: [
      { id: 'sv-old', name: 'Marcus Saver', institution: 'Marcus', kind: 'savings', owner: 'joint', archived: false, createdAt: daysAgo(60), ...stamp },
    ],
    aliases: [],
    snapshots: [
      { id: 'snap-old', accountId: 'sv-old', balance: 2500_00, at: daysAgo(60), deviceId: 'old-phone', createdAt: daysAgo(60) },
    ],
    voids: [],
  };
  await page.goto('.#/settings');
  await page.locator('input[type=file]').setInputFiles({
    name: 'older.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(older)),
  });
  await expect(page.getByText('Imported 1 balance update and 1 account change.')).toBeVisible();

  // Now Settings suggests saving one (Home stays out of it), and one tap does it.
  await page.goto('.#/');
  await expect(page.locator('.net-worth')).toBeVisible();
  await expect(nudge).toHaveCount(0);
  await page.goto('.#/settings');
  await expect(nudge).toHaveText(/No backup saved from this phone yet\s*Save one/);
  const [download] = await Promise.all([page.waitForEvent('download'), nudge.click()]);
  expect(download.suggestedFilename()).toMatch(/^finpair-backup-\d{4}-\d{2}-\d{2}\.json$/);
  await expect(nudge).toHaveCount(0);
  const saved = JSON.parse(await (await download.createReadStream()).toArray().then((c) => Buffer.concat(c).toString()));
  expect(saved.accounts.map((a: { name: string }) => a.name).sort()).toEqual(['Barclaycard', 'Marcus Saver']);

  // Settings says when, and it's remembered after a reload.
  await page.goto('.#/settings');
  await page.reload();
  await expect(page.locator('.group-footer', { hasText: 'Last saved' })).toBeVisible();
  await expect(nudge).toHaveCount(0);

  // The saved file restores everything on a new phone.
  const contextB = await browser.newContext();
  const phoneB = await contextB.newPage();
  await completeSetup(phoneB, 'Adam', 'Sam');
  await phoneB.goto('.#/settings');
  await phoneB.locator('input[type=file]').setInputFiles({
    name: download.suggestedFilename(),
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(saved)),
  });
  await expect(phoneB.getByText(/^Imported 2 balance updates/)).toBeVisible();
  await phoneB.goto('.#/accounts');
  await expect(phoneB.locator('.account-row', { hasText: 'Barclaycard' })).toContainText('£1,800.00');
  await expect(phoneB.locator('.account-row', { hasText: 'Marcus Saver' })).toContainText('£2,500.00');

  await contextA.close();
  await contextB.close();
});
