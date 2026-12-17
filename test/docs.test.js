const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');
const ExcelJS = require('exceljs');
const fontkit = require('fontkit');
const { createApp } = require('../server');
const { orders, orderTotal } = require('../data/orders');
const { autoFitColumns } = require('../services/excelService');

let server;
let base;

async function pdfPages(buffer) {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true }).promise;
  const pages = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const page = await doc.getPage(i);
    const content = await page.getTextContent();
    pages.push(content.items.map((it) => it.str).join(' '));
  }
  return pages;
}

async function loadXlsx(url) {
  const res = await fetch(url);
  assert.equal(res.status, 200);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(Buffer.from(await res.arrayBuffer()));
  return wb;
}

before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

test('данные: 3+ заказа с разными статусами и крупный заказ 25-30 позиций с длинными названиями', () => {
  assert.ok(orders.length >= 3);
  assert.deepEqual([...new Set(orders.map((o) => o.status))].sort(), ['cancelled', 'new', 'paid']);
  const big = orders.find((o) => o.items.length >= 25 && o.items.length <= 30);
  assert.ok(big);
  assert.ok(big.items.some((i) => i.title.length >= 60 && i.title.length <= 95));
  for (const o of orders) {
    for (const k of ['id', 'number', 'date', 'customer', 'status', 'items']) assert.ok(o[k] !== undefined, k);
    assert.ok(o.customer.name && o.customer.email);
    for (const i of o.items) assert.ok(typeof i.qty === 'number' && typeof i.price === 'number');
  }
});

test('шрифты содержат кириллицу и знак рубля', () => {
  for (const f of ['regular.ttf', 'bold.ttf']) {
    const font = fontkit.openSync(path.join(__dirname, '..', 'fonts', f));
    for (const ch of 'Ёжикя₽') assert.ok(font.hasGlyphForCodePoint(ch.codePointAt(0)), `${f}: ${ch}`);
  }
});

test('GET /api/orders: все и фильтр по статусу', async () => {
  const all = await (await fetch(`${base}/api/orders`)).json();
  assert.equal(all.length, orders.length);
  const paid = await (await fetch(`${base}/api/orders?status=paid`)).json();
  assert.ok(paid.length > 0 && paid.every((o) => o.status === 'paid'));
  assert.equal((await fetch(`${base}/api/orders?status=bogus`)).status, 400);
});

test('GET /api/orders/:id: JSON и 404', async () => {
  const res = await fetch(`${base}/api/orders/1`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).number, 'INV-2026-001');
  assert.equal((await fetch(`${base}/api/orders/999`)).status, 404);
  assert.equal((await fetch(`${base}/api/orders/999/pdf`)).status, 404);
});

test('маршрут export/xlsx не перехватывается :id', async () => {
  const res = await fetch(`${base}/api/orders/export/xlsx`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /spreadsheetml/);
  await res.arrayBuffer();
});

test('PDF: заголовки inline по умолчанию, attachment при download=1', async () => {
  const a = await fetch(`${base}/api/orders/1/pdf`);
  assert.equal(a.status, 200);
  assert.equal(a.headers.get('content-type'), 'application/pdf');
  assert.equal(a.headers.get('content-disposition'), 'inline; filename="order-INV-2026-001.pdf"');
  const buf = Buffer.from(await a.arrayBuffer());
  assert.equal(buf.subarray(0, 5).toString(), '%PDF-');
  const b = await fetch(`${base}/api/orders/1/pdf?download=1`);
  assert.equal(b.headers.get('content-disposition'), 'attachment; filename="order-INV-2026-001.pdf"');
  await b.arrayBuffer();
});

test('PDF малого заказа: одна страница, кириллица, QR, итог, нумерация', async () => {
  const buf = Buffer.from(await (await fetch(`${base}/api/orders/1/pdf`)).arrayBuffer());
  const pages = await pdfPages(buf);
  assert.equal(pages.length, 1);
  const text = pages[0];
  assert.match(text, /Счёт INV-2026-001/);
  assert.match(text, /Иванов Иван Иванович/);
  assert.match(text, /Наименование/);
  assert.match(text, /Проверить заказ/);
  assert.match(text, /Страница 1 из 1/);
  assert.match(text, /Итого к оплате/);
  const total = orderTotal(orders[0]).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  assert.ok(text.replace(/\s/g, '').includes(total.replace(/\s/g, '')), total);
  assert.ok(buf.includes(Buffer.from('/Subtype /Image')));
});

test('PDF крупного заказа: 2+ страницы, шапка повторяется, нумерация, без пустых страниц', async () => {
  const big = orders.find((o) => o.items.length >= 25);
  const buf = Buffer.from(await (await fetch(`${base}/api/orders/${big.id}/pdf`)).arrayBuffer());
  const pages = await pdfPages(buf);
  assert.ok(pages.length >= 2, `страниц: ${pages.length}`);
  pages.forEach((text, i) => {
    assert.match(text, /Наименование/, `шапка на стр. ${i + 1}`);
    assert.match(text, new RegExp(`Страница ${i + 1} из ${pages.length}`));
    assert.ok(text.trim().length > 60, `страница ${i + 1} не пустая`);
  });
  const allText = pages.join(' ');
  assert.equal((allText.match(/Итого к оплате/g) || []).length, 1);
  for (let n = 1; n <= big.items.length; n++) {
    assert.ok(new RegExp(`(^|\\s)${n}\\s`).test(allText), `строка ${n}`);
  }
  assert.ok(allText.includes('Монитор 27 дюймов IPS'));
});

test('PDF: все заказы генерируются без ошибок', async () => {
  for (const o of orders) {
    const res = await fetch(`${base}/api/orders/${o.id}/pdf`);
    assert.equal(res.status, 200, o.number);
    await res.arrayBuffer();
  }
});

test('XLSX: заголовки скачивания', async () => {
  const res = await fetch(`${base}/api/orders/export/xlsx`);
  assert.equal(res.headers.get('content-type'), 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  assert.equal(res.headers.get('content-disposition'), 'attachment; filename="orders-report.xlsx"');
  const buf = Buffer.from(await res.arrayBuffer());
  assert.equal(buf.subarray(0, 2).toString(), 'PK');
});

test('XLSX: два листа с нужными названиями', async () => {
  const wb = await loadXlsx(`${base}/api/orders/export/xlsx`);
  assert.deepEqual(wb.worksheets.map((w) => w.name), ['Сводка по заказам', 'Детализация позиций']);
});

test('XLSX сводка: строка на заказ, числа, итоги формулами', async () => {
  const wb = await loadXlsx(`${base}/api/orders/export/xlsx`);
  const ws = wb.getWorksheet('Сводка по заказам');
  assert.deepEqual(ws.getRow(1).values.slice(1), ['Номер', 'Дата', 'Клиент', 'Статус', 'Позиций', 'Итоговая сумма']);
  const n = orders.length;
  for (let i = 0; i < n; i++) {
    const row = ws.getRow(i + 2);
    assert.equal(row.getCell(1).value, orders[i].number);
    assert.equal(row.getCell(5).value, orders[i].items.length);
    assert.equal(typeof row.getCell(6).value, 'number');
    assert.ok(Math.abs(row.getCell(6).value - orderTotal(orders[i])) < 0.001);
  }
  const totals = ws.getRow(n + 2);
  assert.equal(totals.getCell(1).value, 'Итого');
  assert.equal(totals.getCell(2).value.formula, `COUNTA(A2:A${n + 1})`);
  assert.equal(totals.getCell(2).value.result, n);
  assert.equal(totals.getCell(6).value.formula, `SUM(F2:F${n + 1})`);
  assert.equal(totals.font.bold, true);
});

test('XLSX детализация: формулы Кол-во*Цена, числа, итог SUM', async () => {
  const wb = await loadXlsx(`${base}/api/orders/export/xlsx`);
  const ws = wb.getWorksheet('Детализация позиций');
  const itemCount = orders.reduce((s, o) => s + o.items.length, 0);
  assert.equal(ws.rowCount, itemCount + 2);
  for (let r = 2; r <= itemCount + 1; r++) {
    const row = ws.getRow(r);
    assert.equal(typeof row.getCell(4).value, 'number');
    assert.equal(typeof row.getCell(5).value, 'number');
    assert.equal(row.getCell(6).value.formula, `D${r}*E${r}`);
    assert.ok(Math.abs(row.getCell(6).value.result - row.getCell(4).value * row.getCell(5).value) < 0.001);
  }
  const totals = ws.getRow(itemCount + 2);
  assert.equal(totals.getCell(1).value, 'Итого');
  assert.equal(totals.getCell(6).value.formula, `SUM(F2:F${itemCount + 1})`);
  const grand = orders.reduce((s, o) => s + orderTotal(o), 0);
  assert.ok(Math.abs(totals.getCell(6).value.result - grand) < 0.001);
});

test('XLSX оформление: frozen, autoFilter, формат денег, границы, ширина', async () => {
  const wb = await loadXlsx(`${base}/api/orders/export/xlsx`);
  for (const ws of wb.worksheets) {
    assert.equal(ws.views[0].state, 'frozen');
    assert.equal(ws.views[0].ySplit, 1);
    assert.ok(ws.autoFilter, `autoFilter ${ws.name}`);
    assert.equal(ws.getRow(1).font.bold, true);
    assert.equal(ws.getRow(1).getCell(1).fill.fgColor.argb, 'FF1F1F1F');
    assert.equal(ws.getCell('A2').border.top.style, 'thin');
    assert.equal(ws.getCell(`A${ws.rowCount}`).border.bottom.style, 'thin');
    ws.columns.forEach((c) => assert.ok(c.width === undefined || (c.width > 0 && c.width <= 50), `${ws.name} ширина ${c.width}`));
  }
  const summary = wb.getWorksheet('Сводка по заказам');
  const details = wb.getWorksheet('Детализация позиций');
  assert.equal(summary.getCell('F2').numFmt, '#,##0.00 "₽"');
  assert.equal(details.getCell('E2').numFmt, '#,##0.00 "₽"');
  assert.equal(details.getCell('F2').numFmt, '#,##0.00 "₽"');
  assert.equal(details.getColumn(3).width, 50);
});

test('autoFitColumns: узкие данные дают узкую колонку', async () => {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('t');
  ws.columns = [{ header: 'A', key: 'a' }, { header: 'B', key: 'b' }];
  ws.addRow({ a: 'x', b: 'y'.repeat(200) });
  autoFitColumns(ws);
  assert.ok(ws.getColumn(1).width < 10);
  assert.equal(ws.getColumn(2).width, 50);
});

test('XLSX с фильтром статуса: только нужные заказы', async () => {
  const wb = await loadXlsx(`${base}/api/orders/export/xlsx?status=cancelled`);
  const ws = wb.getWorksheet('Сводка по заказам');
  assert.equal(ws.rowCount, 1 + 1 + 1);
  assert.equal(ws.getRow(2).getCell(1).value, 'INV-2026-003');
});

test('XLSX: пустой результат фильтра даёт 404 JSON, неизвестный статус 400', async () => {
  const empty = createApp({ orders: orders.filter((o) => o.status !== 'cancelled') }).listen(0);
  await new Promise((r) => empty.once('listening', r));
  const res = await fetch(`http://127.0.0.1:${empty.address().port}/api/orders/export/xlsx?status=cancelled`);
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /json/);
  empty.close();
  assert.equal((await fetch(`${base}/api/orders/export/xlsx?status=bogus`)).status, 400);
});

test('index.html: фильтр, экспорт, кнопки PDF', async () => {
  const html = await (await fetch(`${base}/`)).text();
  assert.match(html, /Экспорт в Excel \(\.xlsx\)/);
  assert.match(html, /Открыть PDF/);
  assert.match(html, /Скачать PDF/);
  assert.match(html, /Оплаченные/);
});
