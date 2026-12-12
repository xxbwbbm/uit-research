// Kiểm thử: lý do "Không rõ" và nút "Báo lỗi video".
// Chạy: phục vụ thư mục gốc repo ở cổng 8766 (python3 -m http.server 8766, config.json dùng backend local),
// rồi: BASE=http://localhost:8766 H=<sha256 debug> node tests/khong_ro_bao_loi.test.js
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://localhost:8766';
let pass = 0, fail = 0;
const ok = (c, m) => { c ? pass++ : fail++; console.log((c ? '✓ ' : '✗ ') + m); };
// Ép web chạy với dữ liệu cục bộ (không ghi lên Supabase) trong lúc kiểm thử
async function forceLocal(ctx) {
  await ctx.route('**/swipe-web/config.json*', async r => {
    const j = await (await r.fetch()).json(); j.backend = { type: 'local' }; j.cards_source = 'local';
    await r.fulfill({ json: j });
  });
}
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 780 } });
  await forceLocal(ctx);
  await ctx.addInitScript(h => { if (h) sessionStorage.setItem('debug_ok', JSON.stringify({ h, t: Date.now() })); }, process.env.H || '');
  const p = await ctx.newPage(); const errs = []; p.on('pageerror', e => errs.push(e.message));
  const ratings = () => p.evaluate(() => JSON.parse(localStorage.getItem('swipe:ratings') || '[]').filter(r => r.question_id !== '_age'));
  await p.goto(BASE + '/swipe-web/?debug=1&min=2'); await p.waitForSelector('#agree');
  await p.fill('#age', '21'); await p.check('#agree'); await p.click('.cine-begin'); await p.waitForSelector('#pad');
  await p.waitForSelector('.lock.ok');

  // --- Lý do "Không rõ" ---
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(200);
  ok(await p.locator('.reasons').isVisible(), 'Chọn Không rõ thì hiện nhóm lý do');
  ok(await p.locator('.qstep').innerText() === 'Câu 1/4', 'Chưa chọn lý do thì vẫn ở câu 1');
  ok(await p.locator('.act.r').isDisabled(), 'Nút trả lời bị khóa khi đang chọn lý do');
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(200);
  ok(await p.locator('.qstep').innerText() === 'Câu 1/4', 'Phím mũi tên bị bỏ qua khi đang chọn lý do');
  await p.click('.reason-back'); await p.waitForTimeout(150);
  ok(!(await p.locator('.reasons').isVisible()) && !(await p.locator('.act.r').isDisabled()), '“Chọn lại” ẩn lý do và mở lại nút trả lời');
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(150);
  await p.locator('.reason', { hasText: 'Không hiểu ngôn ngữ' }).click(); await p.waitForTimeout(250);
  ok(await p.locator('.qstep').innerText() === 'Câu 2/4', 'Chọn lý do xong thì sang câu 2');
  ok(!(await p.locator('.reasons').isVisible()), 'Sang câu mới thì nhóm lý do ẩn');
  await p.keyboard.press('ArrowUp'); await p.waitForTimeout(150); await p.keyboard.press('4'); await p.waitForTimeout(250);
  ok(await p.locator('.qstep').innerText() === 'Câu 3/4', 'Phím số chọn được lý do');
  await p.keyboard.press('ArrowLeft'); await p.waitForTimeout(250); await p.keyboard.press('ArrowRight'); await p.waitForTimeout(500);
  const r1 = await ratings();
  const byQ = Object.fromEntries(r1.map(r => [r.question_id, r]));
  ok(byQ.child_directed && byQ.child_directed.value === 'unsure' && byQ.child_directed.unsure_reason === 'ngon_ngu', 'Lưu lý do ngon_ngu cho câu 1');
  ok(byQ.problematic && byQ.problematic.unsure_reason === 'kho_chon', 'Lưu lý do kho_chon cho câu 2');
  ok(byQ.distressing && byQ.distressing.unsure_reason === null && byQ.ai_generated.unsure_reason === null, 'Câu trả lời Có/Không không có lý do');
  ok(await p.locator('.count').innerText() === '2/15', 'Chấm xong video 1 thì sang 2/15');

  // --- Báo lỗi bằng tay ---
  await p.waitForSelector('.lock.ok');
  await p.keyboard.press('ArrowRight'); await p.waitForTimeout(150); // trả lời dở câu 1
  const vid2 = await p.evaluate(() => cur.v.id);
  await p.click('.rptbtn'); await p.waitForSelector('.rpt-sheet');
  ok(await p.locator('.rpt-opt').count() === 4, 'Bảng báo lỗi có 4 loại');
  await p.locator('.rpt-opt', { hasText: 'Không có tiếng' }).click(); await p.waitForTimeout(400);
  const vid2b = await p.evaluate(() => cur.v.id);
  ok(await p.locator('.count').innerText() === '2/15', 'Báo lỗi xong vẫn ở vị trí 2/15');
  ok(vid2b !== vid2, 'Đổi sang video khác');
  const reps = await p.evaluate(() => JSON.parse(localStorage.getItem('swipe:reports') || '[]'));
  ok(reps.length === 1 && reps[0].video_id === vid2 && reps[0].report_type === 'khong_tieng' && reps[0].auto === false, 'Ghi đúng bản báo lỗi');
  ok(!(await ratings()).some(r => r.video_id === vid2), 'Không ghi lượt chấm cho video bị báo lỗi');
  ok((await p.evaluate(() => JSON.parse(localStorage.getItem('swipe:reported') || '[]'))).includes(vid2), 'Nhớ video đã báo lỗi để không phát lại cho người này');
  await p.click('.rptbtn'); await p.waitForSelector('.rpt-sheet'); await p.click('.rpt-cancel'); await p.waitForTimeout(150);
  ok(await p.locator('.rpt-sheet').count() === 0 && (await p.evaluate(() => cur.v.id)) === vid2b, 'Hủy thì không báo lỗi, giữ video');

  // --- Lỗi tự động của trình phát ---
  const vid3 = vid2b;
  await p.evaluate(() => onVideoFail('tt_2001')); await p.waitForTimeout(300);
  ok((await p.evaluate(() => cur.v.id)) === vid3, 'Lỗi tạm thời (TikTok 2001) không tự đổi video');
  await p.evaluate(() => onVideoFail('yt_150')); await p.waitForTimeout(400);
  const reps2 = await p.evaluate(() => JSON.parse(localStorage.getItem('swipe:reports') || '[]'));
  const last = reps2[reps2.length - 1];
  ok(last.video_id === vid3 && last.auto === true && last.report_type === 'da_xoa' && last.error_code === 'yt_150', 'Lỗi bị chặn nhúng (YouTube 150) tự báo lỗi');
  ok((await p.evaluate(() => cur.v.id)) !== vid3 && await p.locator('.count').innerText() === '2/15', 'Tự đổi video, giữ vị trí');

  // --- Buổi sau không phát lại video đã báo lỗi ---
  const q = await p.evaluate(() => buildQueue({}).queue.concat(buildQueue({}).spares).map(v => v.id));
  ok(!q.includes(vid2) && !q.includes(vid3), 'Hàng chờ mới không có video người này đã báo lỗi');

  ok(errs.length === 0, 'Không có lỗi JavaScript' + (errs.length ? ': ' + errs.join(' | ') : ''));
  console.log(`\n${pass}/${pass + fail} đạt`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
