// End-to-end smoke test on an emulated iPhone. Run: python3 -m http.server 8080 & node tests/smoke.e2e.cjs
const { chromium, devices } = require('playwright');
const OUT = process.env.SHOTS || '/tmp/fieldwork-shots';
require('fs').mkdirSync(OUT, { recursive: true });
(async () => {
  const b = await chromium.launch();
  const c = await b.newContext({ ...devices['iPhone 13'] });
  const p = await c.newPage();
  const errors = [];
  p.on('pageerror', e => errors.push(e.message));
  p.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  const shot = n => p.screenshot({ path: `${OUT}/${n}.png` });
  await p.goto('http://localhost:8080/index.html');
  await p.waitForSelector('text=Test de positionnement');
  await shot('00-placement');
  await p.click('text=Commencer le test');
  for (let i = 0; i < 24; i++) {
    if (await p.$('[data-y]')) { await p.click(i % 2 ? '[data-n]' : '[data-y]'); }
    if (await p.$('[data-o]')) { await p.click('[data-o] >> nth=0'); }
  }
  await p.waitForSelector('text=Dossier ouvert');
  await p.click('[data-go]');
  await p.waitForSelector('text=Lancer ma séance');
  await shot('01-today');
  // session
  await p.click('[data-a=start]');
  await p.waitForSelector('.session');
  await shot('02-learn');
  for (let i = 0; i < 6; i++) {
    if (await p.$('.session [data-act=ok]')) await p.click('.session [data-act=ok]');
    else if (await p.$('.session [data-act=flip]')) { await p.click('.session [data-act=flip]'); if (i === 1) await shot('03-flash'); await p.click('.session [data-g="3"]'); }
    else if (await p.$('.session [data-k]')) { await p.click('.session [data-k] >> nth=0'); await p.click('.session [data-act=next]'); }
    else if (await p.$('.session [data-act=close]')) break;
  }
  await p.click('.session [data-act=quit]').catch(() => {});
  await p.click('.session [data-act=close]').catch(() => {});
  for (const t of ['plan', 'path', 'missions', 'progress']) {
    await p.click(`[data-tab=${t}]`);
    await p.waitForTimeout(250);
    await shot('10-' + t);
  }
  await p.click('[data-tab=plan]');
  await p.click('.task [data-a=toggle] >> nth=0');
  await shot('11-plan-checked');
  // mission with loupe
  await p.click('[data-tab=missions]');
  await p.click('[data-v=suspicious-invoice]');
  await p.click('[data-act=go]');
  await p.click('[data-k="0"]');
  await p.click('[data-act=next]');
  await p.waitForSelector('[data-inv]');
  const box = await p.locator('[data-field=iban]').boundingBox();
  await p.mouse.move(box.x + 10, box.y + 5); await p.mouse.down(); await p.mouse.move(box.x + 30, box.y + 6);
  await shot('20-invoice-loupe');
  await p.mouse.up();
  await p.waitForSelector('[data-c]');
  await shot('21-invoice-question');
  // progress subviews
  await p.click('[data-act=quit]');
  await p.click('[data-tab=progress]');
  await p.click('text=Bibliothèque'); await shot('30-library');
  await p.click('[data-a=back]'); await p.click('[data-a=settings]'); await shot('31-settings');
  // night mode
  await p.click('[data-tab=today]'); await p.click('[data-v=night]'); await p.waitForTimeout(300); await shot('40-night');
  // state persisted?
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('fieldwork.state.v1')));
  console.log('cards', Object.keys(saved.cards).length, 'clues', saved.clues, 'plan tasks', Object.values(saved.plans)[0].tasks.length);
  console.log('ERRORS', errors.length ? errors : 'none');
  await b.close();
  if (errors.length) process.exit(1);
})().catch(e => { console.error(e); process.exit(1); });
