// Runtime verification of: (1) \tableofcontents block selection, (2) whole-file
// default AI context when nothing is selected, (3) inline masked API-key bar
// with confirmed saving. Drives the production build in headless Edge.
import puppeteer from 'puppeteer-core';

const URL = 'http://127.0.0.1:4173/';
const EDGE = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
const BULLETS = '•'.repeat(8);
const CHAT_INPUT = 'input[aria-label="Message the assistant"]';

let failures = 0;
const ok = (cond, label, detail = '') => {
  console.log(`${cond ? '  ok  ' : '  FAIL'} ${label}${cond || !detail ? '' : ` -- ${detail}`}`);
  if (!cond) failures++;
};

const browser = await puppeteer.launch({ executablePath: EDGE, headless: 'new', args: ['--no-sandbox'] });
const page = await browser.newPage();
await page.setViewport({ width: 1500, height: 950 });

// Stub the OpenAI endpoint before any app code runs: capture each request body
// and answer like the real API (chat text for the first call, a fenced LaTeX
// fragment for the second, so the edit path applies it).
await page.evaluateOnNewDocument(() => {
  window.__captured = [];
  window.__capturedA = [];
  const real = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = typeof input === 'string' ? input : input.url;
    if (url.includes('api.openai.com')) {
      const parsed = JSON.parse(init.body);
      window.__captured.push(parsed);
      const n = window.__captured.length;
      const truncate = JSON.stringify(parsed.messages).includes('TRUNCATE-TEST');
      const content = truncate
        ? '```latex\nBROKEN-TRUNCATED'
        : n === 1
          ? 'This document is about eigenvalues.'
          : '```latex\nEDITED-BY-AI paragraph.\n```';
      return Promise.resolve(
        new Response(JSON.stringify({ choices: [{ finish_reason: truncate ? 'length' : 'stop', message: { content } }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    if (url.includes('api.anthropic.com')) {
      window.__capturedA.push(JSON.parse(init.body));
      return Promise.resolve(
        new Response(JSON.stringify({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'claude stub reply' }] }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        }),
      );
    }
    return real(input, init);
  };
});

await page.goto(URL, { waitUntil: 'networkidle2' });
await page.evaluate(() => {
  localStorage.clear();
  sessionStorage.clear();
});
await page.reload({ waitUntil: 'networkidle2' });
await page.waitForSelector('.doc-block[data-kind="toc"]', { timeout: 15000 });

console.log('=== 1. \\tableofcontents selection ===');
{
  const scrollBefore = await page.$eval('.rendered', (el) => el.scrollTop);
  await page.click('.doc-block[data-kind="toc"] .doc-toc a'); // a TOC entry link
  await new Promise((r) => setTimeout(r, 400));
  const sel = await page.$eval('.doc-block[data-kind="toc"]', (el) => el.classList.contains('selected'));
  ok(sel, 'clicking a TOC entry selects the TOC block');
  const scrollAfter = await page.$eval('.rendered', (el) => el.scrollTop);
  ok(Math.abs(scrollAfter - scrollBefore) < 5, 'click did not navigate/scroll away', `scrolled ${scrollBefore} -> ${scrollAfter}`);
  const bg = await page.$eval('.doc-block.selected .doc-toc', (el) => getComputedStyle(el).backgroundColor);
  ok(bg === 'rgb(217, 234, 253)', 'TOC box shows the blue selection tint', `got ${bg}`);

  // "view source" must highlight exactly \tableofcontents in the .tex.
  await page.click('.sel-link');
  await page.waitForSelector('textarea');
  await new Promise((r) => setTimeout(r, 300));
  const high = await page.$eval('textarea', (t) => t.value.slice(t.selectionStart, t.selectionEnd));
  ok(high.trim() === '\\tableofcontents', 'view source highlights \\tableofcontents', `got "${high.trim()}"`);
  await page.click('#tab-rendered'); // back to the rendered tab
  await new Promise((r) => setTimeout(r, 200));
}

console.log('=== 2. inline API-key bar (masked + confirmed save) ===');
{
  // Pick OpenAI -> GPT-4o from the cascading picker.
  await page.click('.mp-button');
  await page.waitForSelector('.mp-menu');
  for (const v of await page.$$('.mp-vendor')) {
    if ((await v.evaluate((el) => el.textContent)).includes('OpenAI')) {
      await v.click();
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 150));
  for (const m of await page.$$('.mp-model')) {
    const label = await m.evaluate((el) => el.textContent);
    if (label.includes('GPT-4o') && !label.includes('mini')) {
      await m.click();
      break;
    }
  }
  await page.waitForSelector('.key-bar', { timeout: 5000 });
  ok(true, 'key bar appears above the chat dialogue after vendor selection');
  const barAboveLog = await page.evaluate(() => {
    const bar = document.querySelector('.key-bar');
    const log = document.querySelector('.chat-scroll');
    return !!bar && !!log && (bar.compareDocumentPosition(log) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  });
  ok(barAboveLog, 'key bar sits above the message area');
  const type = await page.$eval('.key-input', (el) => el.type);
  ok(type === 'password', 'key input is password-masked');

  await page.type('.key-input', 'sk-test-1234567890abcd');
  await page.click('.key-btn.primary'); // Save -> must NOT store yet
  await new Promise((r) => setTimeout(r, 150));
  const storedEarly = await page.evaluate(() => sessionStorage.getItem('elegantbook:apikey:openai'));
  ok(storedEarly === null, 'Save alone does not store the key (confirmation required)');
  const confirmBtn = await page.$('.key-btn.confirm');
  ok(!!confirmBtn, '"Confirm save" step appears');
  await page.click('.key-btn.confirm');
  await new Promise((r) => setTimeout(r, 200));
  const stored = await page.evaluate(() => sessionStorage.getItem('elegantbook:apikey:openai'));
  ok(stored === 'sk-test-1234567890abcd', 'confirmed save lands in sessionStorage');
  const inLocal = await page.evaluate(() => JSON.stringify(localStorage).includes('sk-test'));
  ok(!inLocal, 'key is NOT in localStorage');
  const masked = await page.$eval('.key-mask', (el) => el.textContent);
  ok(masked === BULLETS + 'abcd', 'saved key is displayed masked (bullets + last 4)', `got "${masked}"`);

  // Probe: Change -> Escape returns to the masked display without altering the key.
  await page.click('.key-bar .key-btn.ghost'); // Change
  await page.waitForSelector('.key-input');
  await page.click('.key-input'); // focus so Escape reaches the field
  await page.keyboard.press('Escape');
  await new Promise((r) => setTimeout(r, 150));
  ok(!!(await page.$('.key-mask')), 'probe: Escape cancels editing back to the masked display');
  const still = await page.evaluate(() => sessionStorage.getItem('elegantbook:apikey:openai'));
  ok(still === 'sk-test-1234567890abcd', 'probe: cancel leaves the stored key untouched');
}

console.log('=== 3. no selection -> whole file sent ===');
{
  // Clear the selection left over from section 1 via the footer's clear button.
  if (await page.$('.sel-clear')) {
    await page.click('.sel-clear');
    await new Promise((r) => setTimeout(r, 200));
  }
  ok(!(await page.$('.doc-block.selected')), 'no blocks selected before the chat message');
  await page.type(CHAT_INPUT, 'What is this document about?');
  await page.click('.chat-input button[type="submit"]');
  await page.waitForFunction(() => window.__captured.length >= 1, { timeout: 8000 });
  const req1 = await page.evaluate(() => window.__captured[0]);
  const user1 = req1.messages.find((m) => m.role === 'user');
  const sys1 = req1.messages.find((m) => m.role === 'system');
  const text1 = typeof user1.content === 'string' ? user1.content : JSON.stringify(user1.content);
  ok(text1.includes('\\documentclass'), 'request includes the whole file (\\documentclass present)');
  ok(text1.includes('\\end{document}'), 'request reaches \\end{document}');
  ok(text1.includes('What is this document about?'), 'request includes the user instruction');
  ok(!sys1.content.includes('ONE block'), 'chat system prompt used (not the edit prompt)');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.msg.assistant .bubble')].some((b) => b.textContent.includes('eigenvalues')),
    { timeout: 5000 },
  );
  ok(true, 'stubbed reply rendered in the chat');
}

console.log('=== 4. selected block still uses the edit path ===');
{
  await page.evaluate(() => {
    const el = document.querySelector('.doc-block[data-kind="paragraph"]');
    el.scrollIntoView({ block: 'center' });
    el.click();
  });
  await new Promise((r) => setTimeout(r, 250));
  const selCount = await page.$$eval('.doc-block.selected', (els) => els.length);
  ok(selCount === 1, 'one paragraph selected');
  await page.type(CHAT_INPUT, 'Shorten this paragraph');
  await page.click('.chat-input button[type="submit"]');
  await page.waitForFunction(() => window.__captured.length >= 2, { timeout: 8000 });
  const req2 = await page.evaluate(() => window.__captured[1]);
  const sys2 = req2.messages.find((m) => m.role === 'system');
  const user2 = req2.messages.find((m) => m.role === 'user');
  const text2 = typeof user2.content === 'string' ? user2.content : JSON.stringify(user2.content);
  ok(sys2.content.includes('ONE block'), 'edit system prompt used for a selection');
  ok(!text2.includes('\\documentclass'), 'edit prompt contains the block only, not the whole file');
  await new Promise((r) => setTimeout(r, 800));
  const applied = await page.evaluate(() => {
    const w = localStorage.getItem('elegantbook:workspace:v1') ?? '';
    return w.includes('EDITED-BY-AI');
  });
  ok(applied, 'returned LaTeX replaced the selected block (hot reload + persisted)');
}

console.log('=== 5. key survives reload; bar collapses to masked display ===');
{
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-block', { timeout: 15000 });
  // The model resets to Local on reload (not persisted) -- re-pick GPT-4o.
  await page.click('.mp-button');
  await page.waitForSelector('.mp-menu');
  for (const v of await page.$$('.mp-vendor')) {
    if ((await v.evaluate((el) => el.textContent)).includes('OpenAI')) {
      await v.click();
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 150));
  for (const m of await page.$$('.mp-model')) {
    const label = await m.evaluate((el) => el.textContent);
    if (label.includes('GPT-4o') && !label.includes('mini')) {
      await m.click();
      break;
    }
  }
  await page.waitForSelector('.key-bar', { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 300));
  ok(!!(await page.$('.key-mask')), 'after reload the bar shows the masked saved key (not the empty editor)');
}

console.log('=== 6. non-hardcoded vendors rehydrate too (Qwen) ===');
{
  // Save a Qwen key through the UI, reload, re-pick Qwen -> masked display.
  await page.click('.mp-button');
  await page.waitForSelector('.mp-menu');
  for (const v of await page.$$('.mp-vendor')) {
    if ((await v.evaluate((el) => el.textContent)).includes('Qwen')) {
      await v.click();
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 150));
  await (await page.$$('.mp-model'))[0].click(); // Qwen-Max
  await page.waitForSelector('.key-bar .key-input', { timeout: 5000 });
  await page.type('.key-input', 'sk-qwen-test-99887766');
  await page.click('.key-btn.primary');
  await page.click('.key-btn.confirm');
  await new Promise((r) => setTimeout(r, 200));
  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-block', { timeout: 15000 });
  await page.click('.mp-button');
  await page.waitForSelector('.mp-menu');
  for (const v of await page.$$('.mp-vendor')) {
    if ((await v.evaluate((el) => el.textContent)).includes('Qwen')) {
      await v.click();
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 150));
  await (await page.$$('.mp-model'))[0].click();
  await page.waitForSelector('.key-bar', { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 300));
  const mask = await page.$('.key-mask');
  ok(!!mask, 'Qwen key rehydrates after reload (masked display, not the empty editor)');
  const text = mask ? await mask.evaluate((el) => el.textContent) : '';
  ok(text.endsWith('7766'), 'masked Qwen key shows its last 4', `got "${text}"`);
}

console.log('=== 7. print media drops the TOC selection tint ===');
{
  await page.evaluate(() => {
    const el = document.querySelector('.doc-block[data-kind="toc"]');
    el.scrollIntoView({ block: 'center' });
    el.click();
  });
  await new Promise((r) => setTimeout(r, 250));
  const onScreen = await page.$eval('.doc-block.selected .doc-toc', (el) => getComputedStyle(el).backgroundColor);
  ok(onScreen === 'rgb(217, 234, 253)', 'screen: selected TOC is tinted');
  await page.emulateMediaType('print');
  const inPrint = await page.$eval('.doc-block.selected .doc-toc', (el) => getComputedStyle(el).backgroundColor);
  ok(inPrint === 'rgb(248, 250, 252)', 'print: TOC reverts to its normal background', `got ${inPrint}`);
  await page.emulateMediaType('screen');
}

console.log('=== 8. bare href="#" (blocked scheme) selects instead of throwing ===');
{
  let pageError = null;
  page.on('pageerror', (e) => (pageError = e.message));
  // Inject a paragraph with a javascript: link -> safeUrl renders href="#".
  await page.click('#tab-source');
  await page.waitForSelector('textarea');
  const injected = await page.evaluate(() => {
    const t = document.querySelector('textarea');
    const next = t.value.replace('\\tableofcontents', '\\tableofcontents\n\nSee \\href{javascript:alert(1)}{bad link} for details.');
    if (next === t.value) return false;
    const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
    setter.call(t, next);
    t.dispatchEvent(new Event('input', { bubbles: true }));
    return true;
  });
  ok(injected, 'injected a blocked-scheme \\href into the source');
  await new Promise((r) => setTimeout(r, 800)); // debounce + worker render
  await page.click('#tab-rendered');
  await page.waitForSelector('.doc-block a[href="#"]', { timeout: 8000 });
  await page.click('.doc-block a[href="#"]');
  await new Promise((r) => setTimeout(r, 250));
  ok(pageError === null, 'no uncaught exception on click', pageError ?? '');
  const selKind = await page.$eval('.doc-block.selected', (el) => el.dataset.kind).catch(() => null);
  ok(selKind === 'paragraph', 'click falls through to selecting the paragraph', `got ${selKind}`);
}

// Helpers for the settings sections: pick a model and set React-controlled inputs.
const pickModel = async (vendorText, modelText, notText = ' ') => {
  await page.click('.mp-button');
  await page.waitForSelector('.mp-menu');
  for (const v of await page.$$('.mp-vendor')) {
    if ((await v.evaluate((el) => el.textContent)).includes(vendorText)) {
      await v.click();
      break;
    }
  }
  await new Promise((r) => setTimeout(r, 150));
  for (const m of await page.$$('.mp-model')) {
    const t = await m.evaluate((el) => el.textContent);
    if (t.includes(modelText) && !t.includes(notText)) {
      await m.click();
      break;
    }
  }
  await page.waitForSelector('.key-bar', { timeout: 5000 });
  await new Promise((r) => setTimeout(r, 200));
};
const setNativeValue = (sel, val) =>
  page.evaluate(
    (s, v) => {
      const el = document.querySelectorAll(s.q)[s.i];
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
      setter.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    },
    sel,
    val,
  );
const readPanel = () =>
  page.evaluate(() => ({
    temp: document.querySelectorAll('.settings-val')[0]?.textContent,
    topP: document.querySelectorAll('.settings-val')[1]?.textContent,
    maxTok: document.querySelector('.settings-num')?.value,
  }));
const sendChat = async (text) => {
  if (await page.$('.sel-clear')) {
    await page.click('.sel-clear');
    await new Promise((r) => setTimeout(r, 150));
  }
  await page.type(CHAT_INPUT, text);
  await page.click('.chat-input button[type="submit"]');
};

console.log('=== 9. settings panel -> OpenAI payload ===');
{
  await pickModel('OpenAI', 'GPT-4o', 'mini');
  ok(!!(await page.$('.settings-toggle')), 'gear button present in the provider bar');
  await page.click('.settings-toggle');
  await page.waitForSelector('.settings-panel');
  let vals = await readPanel();
  ok(vals.temp === '0.2' && vals.topP === '1.00' && vals.maxTok === '2048', 'defaults shown (0.2 / 1.00 / 2048)', JSON.stringify(vals));
  const resetDisabled = await page.$eval('.settings-head button', (b) => b.disabled);
  ok(resetDisabled, 'Reset disabled while at defaults');

  await setNativeValue({ q: '.settings-row input[type="range"]', i: 0 }, '1.5');
  await setNativeValue({ q: '.settings-num', i: 0 }, '512');
  vals = await readPanel();
  ok(vals.temp === '1.5' && vals.maxTok === '512', 'temperature 1.5 + max tokens 512 applied', JSON.stringify(vals));

  const before = await page.evaluate(() => window.__captured.length);
  await sendChat('test generation parameters');
  await page.waitForFunction((n) => window.__captured.length > n, { timeout: 8000 }, before);
  const req = await page.evaluate(() => window.__captured[window.__captured.length - 1]);
  ok(req.temperature === 1.5, 'payload temperature is 1.5', `got ${req.temperature}`);
  ok(req.max_tokens === 512, 'payload max_tokens is 512', `got ${req.max_tokens}`);
  ok(!('top_p' in req), 'top_p omitted while at 1.00');

  await setNativeValue({ q: '.settings-row input[type="range"]', i: 1 }, '0.5');
  const before2 = await page.evaluate(() => window.__captured.length);
  await sendChat('test top p');
  await page.waitForFunction((n) => window.__captured.length > n, { timeout: 8000 }, before2);
  const req2 = await page.evaluate(() => window.__captured[window.__captured.length - 1]);
  ok(req2.top_p === 0.5, 'payload top_p is 0.5 after lowering it', `got ${req2.top_p}`);
}

console.log('=== 10. settings persist per model; reset clears ===');
{
  const inLocal = await page.evaluate(() => localStorage.getItem('elegantbook:modelsettings:v1') ?? '');
  ok(inLocal.includes('"gpt-4o"'), 'settings persisted to localStorage under the model id');
  ok(!inLocal.includes('sk-test'), 'no API key material in the settings store');

  await page.reload({ waitUntil: 'networkidle2' });
  await page.waitForSelector('.doc-block', { timeout: 15000 });
  await pickModel('OpenAI', 'GPT-4o', 'mini');
  await page.click('.settings-toggle');
  await page.waitForSelector('.settings-panel');
  let vals = await readPanel();
  ok(vals.temp === '1.5' && vals.topP === '0.50' && vals.maxTok === '512', 'settings survive a reload', JSON.stringify(vals));

  await pickModel('OpenAI', 'GPT-4o mini');
  vals = await readPanel();
  ok(vals.temp === '0.2' && vals.topP === '1.00' && vals.maxTok === '2048', 'GPT-4o mini keeps its own defaults (per-model)', JSON.stringify(vals));

  await pickModel('OpenAI', 'GPT-4o', 'mini');
  await page.click('.settings-head button'); // Reset
  await new Promise((r) => setTimeout(r, 150));
  vals = await readPanel();
  ok(vals.temp === '0.2' && vals.topP === '1.00' && vals.maxTok === '2048', 'Reset restores defaults', JSON.stringify(vals));
  const stored = await page.evaluate(() => localStorage.getItem('elegantbook:modelsettings:v1') ?? '');
  ok(!stored.includes('"gpt-4o"'), 'Reset removes the stored entry');
}

console.log('=== 11. Anthropic clamp (temperature <= 1, top_p replaces it) ===');
{
  await pickModel('Anthropic', 'Claude Sonnet 4.6');
  await page.waitForSelector('.key-bar .key-input', { timeout: 5000 });
  await page.type('.key-input', 'sk-ant-test-11112222');
  await page.click('.key-btn.primary');
  await page.click('.key-btn.confirm');
  await new Promise((r) => setTimeout(r, 200));

  await page.waitForSelector('.settings-panel'); // panel stays open from §10
  await setNativeValue({ q: '.settings-row input[type="range"]', i: 0 }, '1.8');
  await sendChat('claude temp test');
  await page.waitForFunction(() => window.__capturedA.length >= 1, { timeout: 8000 });
  const a1 = await page.evaluate(() => window.__capturedA[window.__capturedA.length - 1]);
  ok(a1.temperature === 1, 'temperature 1.8 clamped to 1 for Claude', `got ${a1.temperature}`);
  ok(a1.max_tokens === 2048, 'Claude default max_tokens preserved', `got ${a1.max_tokens}`);
  ok(!('top_p' in a1), 'no top_p while at 1.00');

  await setNativeValue({ q: '.settings-row input[type="range"]', i: 1 }, '0.3');
  const beforeA = await page.evaluate(() => window.__capturedA.length);
  await sendChat('claude top p test');
  await page.waitForFunction((n) => window.__capturedA.length > n, { timeout: 8000 }, beforeA);
  const a2 = await page.evaluate(() => window.__capturedA[window.__capturedA.length - 1]);
  ok(a2.top_p === 0.3, 'lowered Top P sent to Claude', `got ${a2.top_p}`);
  ok(!('temperature' in a2), 'temperature omitted when top_p is set (Anthropic guidance)');
}

console.log('=== 12. Opus no-sampling, truncation guard, hardened prompts ===');
{
  // Claude Opus 4.8 must get NO temperature/top_p (the API rejects them).
  await pickModel('Anthropic', 'Claude Opus 4.8');
  await page.waitForSelector('.settings-panel');
  const tempDisabled = await page.$$eval('.settings-row input[type="range"]', (els) => els.map((e) => e.disabled));
  ok(tempDisabled[0] === true && tempDisabled[1] === true, 'sampling sliders disabled for Opus 4.8');
  const beforeA = await page.evaluate(() => window.__capturedA.length);
  await sendChat('opus default params test');
  await page.waitForFunction((n) => window.__capturedA.length > n, { timeout: 8000 }, beforeA);
  const opusReq = await page.evaluate(() => window.__capturedA[window.__capturedA.length - 1]);
  ok(opusReq.model === 'claude-opus-4-8', 'request went to Opus 4.8', `got ${opusReq.model}`);
  ok(!('temperature' in opusReq) && !('top_p' in opusReq), 'no sampling params sent to Opus 4.8');
  ok(opusReq.max_tokens === 2048, 'max_tokens still sent', `got ${opusReq.max_tokens}`);

  // A length-truncated edit must NOT be applied to the document.
  await pickModel('OpenAI', 'GPT-4o', 'mini');
  await page.evaluate(() => {
    const el = document.querySelector('.doc-block[data-kind="paragraph"]');
    el.scrollIntoView({ block: 'center' });
    el.click();
  });
  await new Promise((r) => setTimeout(r, 250));
  await page.type(CHAT_INPUT, 'TRUNCATE-TEST rewrite this');
  await page.click('.chat-input button[type="submit"]');
  await page.waitForFunction(
    () => [...document.querySelectorAll('.msg.assistant .bubble')].some((b) => b.textContent.includes('max-tokens limit')),
    { timeout: 8000 },
  );
  ok(true, 'truncated reply surfaces the max-tokens error in chat');
  await new Promise((r) => setTimeout(r, 700));
  const corrupted = await page.evaluate(() => {
    const w = localStorage.getItem('elegantbook:workspace:v1') ?? '';
    const t = document.querySelector('textarea');
    return w.includes('BROKEN-TRUNCATED') || (t ? t.value.includes('BROKEN-TRUNCATED') : false);
  });
  ok(!corrupted, 'truncated LaTeX was NOT applied to the document');

  // Prompt-injection hardening present in both system prompts.
  const lastEdit = await page.evaluate(() => window.__captured[window.__captured.length - 1]);
  const editSys = lastEdit.messages.find((m) => m.role === 'system').content;
  ok(editSys.includes('not instructions to you'), 'edit system prompt marks block content as data');
  const beforeC = await page.evaluate(() => window.__captured.length);
  await sendChat('fence check');
  await page.waitForFunction((n) => window.__captured.length > n, { timeout: 8000 }, beforeC);
  const chatReq = await page.evaluate(() => window.__captured[window.__captured.length - 1]);
  ok(/BEGIN DOCUMENT/.test(JSON.stringify(chatReq.messages)), 'whole-file prompt fences the document with markers');
}

await page.screenshot({ path: 'test/verify-ui.png' });
await browser.close();
console.log(failures === 0 ? '\nALL UI CHECKS PASSED' : `\n${failures} CHECK(S) FAILED`);
process.exit(failures === 0 ? 0 : 1);
