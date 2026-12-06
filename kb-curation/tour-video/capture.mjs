// Screenshots of each screen at 2× (→ public/) and where things are on them (→ src/boxes.json).
// Run against a LOCAL copy of the app only: it clicks Publish, Release, Approve and Publish version.
import { chromium } from 'playwright';
import fs from 'fs';
const B = process.env.BASE || 'http://localhost:3010', BOT = process.env.BOT || 'k12', ARTICLE = process.env.ARTICLE || '781', out = 'public';
const ADDED = ['Student Guide to Getting Started with Proctorio:', 'Troubleshooting Guide'];   // the lines the example suggestion adds
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 2, storageState: process.env.STATE || 'build/state.json' });
const page = await ctx.newPage();
const boxes = {};
const go = async (p, wait = 1500) => { await page.goto(B + '/' + BOT + p); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(wait); };
const box = async (name, loc) => { const b = await loc.first().boundingBox().catch(() => null); boxes[name] = b; if (!b) console.log('NO BOX', name); };
const union = async (name, locs) => {
  const bs = (await Promise.all(locs.map((l) => l.first().boundingBox().catch(() => null)))).filter(Boolean);
  if (!bs.length) { boxes[name] = null; return console.log('NO BOX', name); }
  const x = Math.min(...bs.map((b) => b.x)), y = Math.min(...bs.map((b) => b.y));
  boxes[name] = { x, y, width: Math.max(...bs.map((b) => b.x + b.width)) - x, height: Math.max(...bs.map((b) => b.y + b.height)) - y };
};
const shot = async (n) => { await page.mouse.move(-10, -10); await page.waitForTimeout(350); await page.screenshot({ path: `${out}/${n}.png` }); console.log('shot', n); };
const up = (loc, n) => loc.locator(`xpath=ancestor::*[${n}]`);
const added = () => ADDED.map((t) => page.locator('main').getByText(t, { exact: false }).last());
const toChange = async () => { await added()[0].scrollIntoViewIfNeeded(); await page.evaluate(() => { for (const el of document.querySelectorAll('main, main div')) if (el.scrollHeight > el.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(el).overflowY)) el.scrollTop -= 0; }); await page.waitForTimeout(500); };

// home
await go('/home', 4500);
await box('home.banner', up(page.getByText('Live chatbot reads'), 3));
await box('home.needs', up(page.getByText('Ready to release'), 4));
await shot('home');
// knowledge base
await go('/servicenow/kb');
await box('kb.tabs', up(page.getByText('Pending retirement').first(), 1));
await shot('kb');
await page.locator('select').filter({ hasText: 'Flags' }).first().selectOption({ label: 'Internal only' }).catch(async () => { await page.locator('select').first().selectOption({ index: 1 }); });
await page.waitForTimeout(1500);
await box('kb.internal', page.locator('main').getByText('Internal only', { exact: true }).nth(1));
await shot('kb-internal');
// web pages
await go('/servicenow/web-pages');
await union('wp.pull', [up(page.getByText('Last pulled'), 1), up(page.getByText('Next pull'), 1)]);
await shot('webpages');
// to do
await go('/servicenow');
await box('todo.row', up(page.locator('main').getByText('Proctor Information').first(), 2));
await box('todo.badge', page.locator('nav, aside').getByText('To do').first());
await shot('todo');
// article: why, what changed, publish
await go(`/servicenow/article/${ARTICLE}`);
await box('art.reason', up(page.getByText('Why this was suggested'), 1));
await shot('article');
await toChange();
await union('art.diff', added());
await box('art.publish', page.getByRole('button', { name: /^Publish/ }));
await shot('article-diff');
await page.getByRole('button', { name: /^Publish/ }).first().click(); await page.waitForTimeout(2200);
await box('art.state', up(page.getByText('State', { exact: true }), 1));
await shot('article-published');
// release
await go('/servicenow/publish');
await page.getByPlaceholder(/What is in this version/).fill('Proctorio guides added from the Proctor Information page');
await box('rel.next', up(page.getByText('NEXT VERSION', { exact: false }), 1));
await box('rel.button', page.getByRole('button', { name: /Release version/ }));
await shot('release');
await page.getByRole('button', { name: /Release version/ }).first().click(); await page.waitForTimeout(2500);
await box('rel.history', page.getByText('Version history').locator('xpath=following-sibling::*[1]'));
await shot('release-done');
// chatbot KB, its review, one entry
await go('/chatbot');
await box('cb.follow', up(page.getByText('Follow a KB Curation article'), 1));
await box('cb.waiting', up(page.getByText('Waiting for review'), 1));
await shot('chatbot');
await go('/chatbot/review');
const row = page.locator('main a[href*="/chatbot/entry/"]').first();
await box('cbr.row', row);
await shot('chatbot-review');
await row.click(); await page.waitForLoadState('networkidle').catch(() => {}); await page.waitForTimeout(1800);
await toChange();
await union('cbe.diff', added());
await shot('chatbot-entry');
await page.getByRole('button', { name: /Approve/ }).first().scrollIntoViewIfNeeded(); await page.waitForTimeout(500);
await box('cbe.approve', page.getByRole('button', { name: /Approve/ }));
await shot('chatbot-entry-bottom');
await page.getByRole('button', { name: /Approve/ }).first().click(); await page.waitForTimeout(2200);
await shot('chatbot-entry-done');
// publish the chatbot KB; the switch
await go('/chatbot/publish');
await page.getByPlaceholder(/What is in this version/).fill('Proctorio guides added');
await box('cbp.switch', up(page.getByRole('switch'), 1));
await box('cbp.banner', up(page.getByRole('switch'), 2));
await box('cbp.button', page.getByRole('button', { name: /Publish version/ }));
await shot('chatbot-publish');
await page.getByRole('button', { name: /Publish version/ }).first().click(); await page.waitForTimeout(2500);
await box('cbp.history', page.getByText('Version history').locator('xpath=following-sibling::*[1]'));
await shot('chatbot-publish-done');
// history and users
await go('/history');
await box('hist.list', page.locator('main').locator('ul, ol, [class*="divide"]').first());
await shot('history');
await go('/users');
await box('users.table', page.locator('main table, main ul, main [class*="divide"]').first());
await shot('users');
fs.writeFileSync('src/boxes.json', JSON.stringify(boxes, null, 1));
await browser.close();
