// Post-deploy smoke against the live site: render works, TOC selectable,
// provider bar + settings gear appear for a commercial model.
import puppeteer from 'puppeteer-core';

const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1500, height: 950 });

let failures = 0;
const ok = (cond, label, detail = '') => {
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${label}${cond || !detail ? '' : ` -- ${detail}`}`);
  if (!cond) failures++;
};

await page.goto('https://elegant-book.vercel.app/', { waitUntil: 'networkidle2', timeout: 60000 });
await page.waitForSelector('.doc-block[data-kind="toc"]', { timeout: 30000 });
ok(true, 'live site renders the sample (worker pipeline up)');

await page.click('.doc-block[data-kind="toc"] .doc-toc a');
await new Promise((r) => setTimeout(r, 400));
ok(
  await page.$eval('.doc-block[data-kind="toc"]', (el) => el.classList.contains('selected')),
  'TOC selectable on live',
);

await page.click('.mp-button');
await page.waitForSelector('.mp-menu');
for (const v of await page.$$('.mp-vendor')) {
  if ((await v.evaluate((el) => el.textContent)).includes('OpenAI')) {
    await v.click();
    break;
  }
}
await new Promise((r) => setTimeout(r, 200));
for (const m of await page.$$('.mp-model')) {
  if ((await m.evaluate((el) => el.textContent)).includes('GPT-4o mini')) {
    await m.click();
    break;
  }
}
await page.waitForSelector('.key-bar', { timeout: 5000 });
ok(true, 'inline key bar appears on live');
ok((await page.$eval('.key-input', (el) => el.type)) === 'password', 'key input masked on live');
ok(!!(await page.$('.settings-toggle')), 'settings gear present on live');
await page.click('.settings-toggle');
await page.waitForSelector('.settings-panel', { timeout: 5000 });
ok(true, 'settings panel opens on live');

await page.screenshot({ path: 'test/verify-live.png' });
await browser.close();
console.log(failures === 0 ? '\nLIVE CHECKS PASSED' : `\n${failures} LIVE CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
