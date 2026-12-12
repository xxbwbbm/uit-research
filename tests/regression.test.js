// Bộ kiểm thử chính của web khảo sát (Playwright). Xem tests/README.md để biết cách chạy.
const { chromium } = require('playwright');
const fs = require('fs');
const BASE = (process.env.BASE || 'http://localhost:8766') + '/swipe-web/';
const OUT = process.env.OUT || require('os').tmpdir() + '/swipe-shots'; fs.mkdirSync(OUT, { recursive: true });
let fails = 0, passes = 0;
const ok = (c, m) => { if (c) passes++; else fails++; if (!c || process.env.V) console.log((c ? 'PASS ' : 'FAIL ') + m); };

// Ép web chạy với dữ liệu cục bộ (không ghi lên Supabase) trong lúc kiểm thử
async function forceLocal(ctx) {
  await ctx.route('**/swipe-web/config.json*', async r => {
    const j = await (await r.fetch()).json(); j.backend = { type: 'local' }; j.cards_source = 'local';
    await r.fulfill({ json: j });
  });
}
(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await browser.newContext({ viewport: { width: 390, height: 780 } });
  await forceLocal(ctx);
  await ctx.route('**/swipe-web/config.json', async r => { const res = await r.fetch(); const j = await res.json(); j.cutscene.seconds = 1.5; j.cutscene.sound = false; r.fulfill({ json: j }); });
  await ctx.route('**/swipe-web/videos.json', async r => { const res = await r.fetch(); const j = await res.json(); j[0] = { ...j[1], id: 'demo01' }; r.fulfill({ json: j }); });
  await ctx.addInitScript(() => sessionStorage.setItem('debug_ok', JSON.stringify({h:'919d075cbb9246ce1c0e83b551f92f5e4fd817795e4b26214c71b9c3d7c16aa4',t:Date.now()})));
  const page = await ctx.newPage();
  const errors = [];
  page.on('response', r => { if (r.status() >= 400 && !/\/common\//.test(r.url())) errors.push('HTTP ' + r.status() + ' ' + r.url()); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));

  /* ---- intro ---- */
  await page.goto(BASE + '?admin=1&min=2');
  await page.waitForSelector('#agree');
  await page.waitForTimeout(900);
  ok((await page.locator('.cine-step').textContent()).includes('Ước tính khoảng 4 phút'), 'Intro hiện ước tính (min=2s: 15 x 14s ≈ 4 phút)');
  ok((await page.locator('.cine-consent li').first().textContent()).length > 0 && (await page.locator('.cine-consent').textContent()).includes('15 video'), 'Văn bản đồng ý hiện đúng 15 video');
  ok((await page.locator('.cine-begin').isDisabled()), 'Nút Bắt đầu khóa khi chưa tick');
  await page.screenshot({ path: OUT + '/1_intro.png' });
  if (await page.locator('#age').count()) await page.fill('#age', '21'); await page.check('#agree');
  await page.click('.cine-begin');
  await page.waitForSelector('#pad');
  ok((await page.locator('.count').textContent()) === '1/15', 'Đếm tiến độ bắt đầu 1/15');
  await page.keyboard.press('ArrowRight'); await page.waitForTimeout(300);
  ok((await page.locator('.count').textContent()) === '1/15', 'Quẹt sớm bị chặn');

  /* ---- 15 video ---- */
  const dirs = ['ArrowRight', 'ArrowLeft', 'ArrowUp'];
  for (let i = 0; i < 15; i++) {
    await page.waitForSelector('.lock.ok', { timeout: 6000 });
    ok((await page.locator('.count').textContent()) === `${i + 1}/15`, `Tiến độ ${i + 1}/15`);
    if (i === 2 && await page.locator('.chiprow').count()) {
      await page.locator('.chiprow').nth(0).locator('.chip', { hasText: 'Có' }).click();
      await page.locator('.chiprow').nth(1).locator('.chip', { hasText: 'Không' }).first().click();
    }
    for (let j = 0; j < 4; j++) { const k = dirs[(i + j) % 3]; await page.keyboard.press(k); if (k === 'ArrowUp') { await page.waitForTimeout(80); await page.keyboard.press('1'); } await page.waitForTimeout(j < 3 ? 120 : 450); }
  }
  await page.waitForSelector('text=Bạn đã chấm xong');
  ok((await page.locator('.timeinfo').count()) === 0, 'Màn kết thúc không còn phần chi tiết thời gian');
  await page.screenshot({ path: OUT + '/4_end.png' });

  const ratings = await page.evaluate(() => JSON.parse(localStorage.getItem('swipe:ratings')));
  const main = ratings.filter(r => r.question_id === 'child_directed');
  ok(main.length === 15 && new Set(main.map(r => r.video_id)).size === 15, '15 dòng child_directed, 15 video khác nhau');
  ok(main.filter(r => r.is_gold).length === 2, '2 video gold');
  ok(main.map(r => r.position).sort((a, b) => a - b).join() === Array.from({ length: 15 }, (_, i) => i + 1).join(), 'position 1..15');
  const sess = ratings.filter(r => r.question_id === '_session');
  ok(sess.length === 1 && sess[0].value === 'done' && sess[0].dwell_ms > 0 && sess[0].position === 15, 'Có 1 dòng _session (dwell_ms=' + (sess[0] && sess[0].dwell_ms) + ')');
  ok(sess[0].watched_ms >= 15 * 1800, '_session.watched_ms = tổng thời gian xem (' + sess[0].watched_ms + ')');
  ok(['yes', 'no', 'unsure'].every(v => main.map(r => r.value).includes(v)), 'Đủ yes/no/unsure');
  ok(['problematic', 'distressing', 'ai_generated'].every(q => ratings.filter(r => r.question_id === q).length === 15), 'Đủ 4 câu cho mỗi video');

  /* ---- xé pack kiểu Pokémon ---- */
  await page.click('.btn:has-text("Mở pack")');
  await page.waitForSelector('.pack3d');
  ok(await page.locator('.tearzone').count() === 1, 'Có vùng xé pack');
  await page.screenshot({ path: OUT + '/5_pack.png' });
  const z = await page.locator('.tearzone').boundingBox();
  await page.mouse.move(z.x + 6, z.y + 40); await page.mouse.down();
  await page.mouse.move(z.x + z.width / 2, z.y + 40, { steps: 5 });
  await page.screenshot({ path: OUT + '/5b_slash.png' });
  await page.mouse.move(z.x + z.width - 6, z.y + 40, { steps: 5 }); await page.mouse.up();
  await page.waitForSelector('.revealslot .pcard', { timeout: 5000 });
  ok(await page.locator('.flip').count() === 0, 'Không còn kiểu lật từng thẻ');
  ok((await page.locator('.revealslot .pcard').count()) === 1, 'Chỉ hiện 1 thẻ tại một thời điểm');
  ok((await page.locator('.revealslot').locator('..').textContent()).includes('1/7'), 'Bộ đếm 1/7');
  await page.screenshot({ path: OUT + '/6_reveal1.png' });
  let sawCs = false;
  for (let k = 0; k < 30 && !(await page.locator('.hand').count()); k++) {
    if (await page.locator('.cs').count()) { sawCs = true; await page.waitForTimeout(400); continue; }
    if (await page.locator('.revealslot .pcard').count()) await page.locator('.revealslot').click();
    await page.waitForTimeout(500);
  }
  await page.waitForSelector('.hand .pcard.mini');
  ok(await page.locator('.hand .pcard.mini').count() === 7, 'Tổng kết hiện 7 thẻ');
  await page.screenshot({ path: OUT + '/7_summary.png' });
  const inv = await page.evaluate(() => JSON.parse(localStorage.getItem('swipe:inventory')));
  ok(inv.length === 7 && new Set(inv.map(r => r.card_id)).size === 7, 'Inventory 7 thẻ khác nhau');
  const cj = JSON.parse(require('fs').readFileSync(require('path').join(__dirname, '..', 'swipe-web', 'cards.json'), 'utf8')); const cl = Array.isArray(cj) ? cj : cj.cards;
  const tierOf = id => (cl.find(c => String(c.id) === String(id)) || {}).tier;
  ok(inv.some(r => ['evil', 'angel'].includes(tierOf(r.card_id))), 'Pack đầu tiên có ≥1 thẻ Evil/Angel');
  ok(inv.some(r => tierOf(r.card_id) === 'evil') === sawCs || inv.some(r => tierOf(r.card_id) === 'angel'), 'Cutscene chạy khi có thẻ Evil/Angel (sawCs=' + sawCs + ')');
  ok(inv.some(r => ['legendary', 'mythic'].includes(tierOf(r.card_id))), 'Pack đảm bảo ≥1 thẻ mythic/legendary: ' + inv.map(r => tierOf(r.card_id)));
  ok(await page.evaluate(() => JSON.parse(localStorage.getItem('swipe:packs'))) === 0, 'Pack đã trừ về 0');

  /* ---- bộ sưu tập: Evil | Angel chia đôi ---- */
  await page.click('.btn:has-text("Xem bộ sưu tập")');
  await page.waitForSelector('.split');
  const blocks = await page.locator('.split > .tier-block').evaluateAll(els => els.map(e => e.dataset.tier));
  ok(blocks.join() === 'evil,angel', 'Hàng đầu chia đôi: trái evil, phải angel (' + blocks + ')');
  const bx = await page.locator('.split > .tier-block').evaluateAll(els => els.map(e => e.getBoundingClientRect().x));
  ok(bx[0] < bx[1], 'Evil nằm bên trái Angel');
  const heads = await page.locator('.tier-block h3 b').allTextContents();
  ok(heads.join() === 'Evil,Angel,Legendary,Mythic,Rare,Uncommon,Common', 'Tên tier tiếng Anh, thứ tự đúng: ' + heads);
  const ownedSpecial = await page.locator('.split .cell:not(.unknown)').count();
  const unknown = await page.locator('.split .cell.unknown').count();
  ok(ownedSpecial + unknown === 10, `Evil+Angel luôn đủ 10 ô (có ${ownedSpecial}, dấu ? ${unknown})`);
  ok(unknown >= 7, 'Ô chưa tìm thấy hiện dấu ?');
  ok((await page.locator('.split .cell.unknown').first().textContent()).trim() === '?', 'Ô chưa có hiện ký tự "?"');
  ok((await page.locator('.tier-block[data-tier=common] .cell.unknown').count()) === 0, 'Tier thường không hiện ô ?');
  await page.screenshot({ path: OUT + '/8_collection.png', fullPage: true });
  await page.click('.filters .chip:has-text("Evil")'); await page.click('.filters .chip:has-text("Legendary")');
  const ft = await page.locator('.tier-block').evaluateAll(els => els.map(e => e.dataset.tier));
  ok(ft.join() === 'evil,legendary', 'Lọc chỉ Evil + Legendary: ' + ft);
  await page.click('text=Admin: hiện cả thẻ chưa có');
  ok((await page.locator('.tier-block[data-tier=legendary] .cell img').count()) === 20 && (await page.locator('.cell.unknown').count()) === 0, 'Admin xem đủ 20 ảnh Legendary + 5 Evil');
  await page.screenshot({ path: OUT + '/9_filter.png', fullPage: true });
  await page.click('.filters .chip:has-text("Tất cả")');
  ok((await page.locator('.split').count()) === 1, 'Bấm Tất cả thì quay lại bố cục đầy đủ');

  /* ---- thời gian trung bình ---- */
  await page.evaluate(() => {
    const rows = JSON.parse(localStorage.getItem('swipe:ratings'));
    for (let i = 0; i < 6; i++) rows.push({ study_id: 'pilot-001', question_id: 'child_directed', value: 'yes', dwell_ms: 20000, watched_ms: 18000 });
    localStorage.setItem('swipe:ratings', JSON.stringify(rows));
  });
  await page.goto(BASE + '?admin=1&min=1');
  await page.waitForSelector('#agree');
  await page.waitForTimeout(1200);
  const ti = await page.locator('.cine-step').textContent();
  ok(/Chấm 1 video trung bình \d+ giây \(từ \d+ lượt chấm\)/.test(ti), 'Intro hiện TB chấm 1 video: ' + ti.trim());

  /* ---- phiên 2: 15 video, không lặp video thường ---- */
  const firstSeen = new Set(main.filter(r => !r.is_gold).map(r => r.video_id));
  if (await page.locator('#age').count()) await page.fill('#age', '21'); await page.check('#agree'); await page.click('.cine-begin'); await page.waitForSelector('#pad');
  for (let i = 0; i < 15; i++) { await page.waitForSelector('.lock.ok', { timeout: 6000 }); for (let j = 0; j < 4; j++) { await page.keyboard.press('ArrowRight'); await page.waitForTimeout(j < 3 ? 120 : 400); } }
  const all = await page.evaluate(() => JSON.parse(localStorage.getItem('swipe:ratings')));
  const s2 = all.filter(r => r.question_id === 'child_directed' && r.session_id && r.session_id !== main[0].session_id && !r.is_gold);
  ok(s2.length === 13 && s2.every(r => !firstSeen.has(r.video_id)), 'Phiên 2: 13 video thường, không lặp phiên 1');

  /* ---- khóa 15 giây thật ---- */
  const ctx2 = await browser.newContext({ viewport: { width: 390, height: 780 } }); await forceLocal(ctx2);
  const p2 = await ctx2.newPage();
  await p2.goto(BASE); if (await p2.locator('#age').count()) await p2.fill('#age', '21'); await p2.check('#agree'); await p2.click('.cine-begin'); await p2.waitForSelector('#pad');
  await p2.waitForTimeout(6000);
  await p2.keyboard.press('ArrowRight'); await p2.waitForTimeout(300);
  ok((await p2.locator('.count').textContent()).startsWith('1/'), 'Giây ~6 vẫn bị chặn');
  await p2.waitForTimeout(10000);
  for (let j = 0; j < 4; j++) { await p2.keyboard.press('ArrowLeft'); await p2.waitForTimeout(150); } await p2.waitForTimeout(400);
  ok((await p2.locator('.count').textContent()).startsWith('2/'), 'Sau ~16s quẹt được');
  const r2 = await p2.evaluate(() => JSON.parse(localStorage.getItem('swipe:ratings'))[0]);
  ok(r2.watched_ms >= 14800, 'watched_ms = ' + r2.watched_ms);

  console.log(`\n${passes} đạt, ${fails} thất bại. Lỗi trang:`, errors.length ? errors : 'không có');
  await browser.close();
})();
