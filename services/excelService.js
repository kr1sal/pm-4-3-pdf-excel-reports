const ExcelJS = require('exceljs');
const { STATUS_LABELS, orderTotal } = require('../data/orders');

const MONEY_FORMAT = '#,##0.00 "₽"';
const MAX_COLUMN_WIDTH = 50;
const THIN = { style: 'thin', color: { argb: 'FF999999' } };
const BORDER = { top: THIN, left: THIN, bottom: THIN, right: THIN };

function styleHeader(sheet) {
  const header = sheet.getRow(1);
  header.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F1F1F' } };
  header.alignment = { vertical: 'middle' };
  header.height = 22;
}

function cellText(cell) {
  const v = cell.value;
  if (v === null || v === undefined) return '';
  if (typeof v === 'object' && v.formula !== undefined) return v.result === undefined ? '' : cellText({ value: v.result, numFmt: cell.numFmt });
  if (v instanceof Date) return '2026-01-01';
  if (typeof v === 'number') {
    const text = v.toLocaleString('ru-RU', { minimumFractionDigits: cell.numFmt ? 2 : 0, maximumFractionDigits: 2 });
    return cell.numFmt && cell.numFmt.includes('₽') ? `${text} ₽` : text;
  }
  return String(v);
}

function autoFitColumns(sheet) {
  sheet.columns.forEach((column) => {
    let max = String(column.header || '').length;
    column.eachCell({ includeEmpty: false }, (cell) => {
      max = Math.max(max, cellText(cell).length);
    });
    column.width = Math.min(max + 3, MAX_COLUMN_WIDTH);
  });
}

function applyBorders(sheet, lastRow) {
  for (let r = 1; r <= lastRow; r++) {
    const row = sheet.getRow(r);
    for (let c = 1; c <= sheet.columnCount; c++) row.getCell(c).border = BORDER;
  }
}

function buildSummarySheet(workbook, orders) {
  const sheet = workbook.addWorksheet('Сводка по заказам', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Номер', key: 'number' },
    { header: 'Дата', key: 'date' },
    { header: 'Клиент', key: 'customer' },
    { header: 'Статус', key: 'status' },
    { header: 'Позиций', key: 'count' },
    { header: 'Итоговая сумма', key: 'total' }
  ];
  styleHeader(sheet);

  orders.forEach((order) => {
    sheet.addRow({
      number: order.number,
      date: order.date,
      customer: order.customer.name,
      status: STATUS_LABELS[order.status] || order.status,
      count: order.items.length,
      total: orderTotal(order)
    });
  });

  const last = orders.length + 1;
  const totalsRow = sheet.addRow({});
  totalsRow.getCell(1).value = 'Итого';
  totalsRow.getCell(2).value = { formula: `COUNTA(A2:A${last})`, result: orders.length };
  totalsRow.getCell(2).numFmt = '0" зак."';
  totalsRow.getCell(5).value = { formula: `SUM(E2:E${last})`, result: orders.reduce((s, o) => s + o.items.length, 0) };
  totalsRow.getCell(6).value = { formula: `SUM(F2:F${last})`, result: orders.reduce((s, o) => s + orderTotal(o), 0) };
  totalsRow.font = { bold: true };
  totalsRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEFEF' } };

  sheet.getColumn('total').numFmt = MONEY_FORMAT;
  sheet.getCell('B1').numFmt = 'General';
  totalsRow.getCell(2).numFmt = '0" зак."';
  sheet.getCell('F1').numFmt = 'General';
  sheet.autoFilter = `A1:F${last}`;
  applyBorders(sheet, last + 1);
  autoFitColumns(sheet);
}

function buildDetailsSheet(workbook, orders) {
  const sheet = workbook.addWorksheet('Детализация позиций', { views: [{ state: 'frozen', ySplit: 1 }] });
  sheet.columns = [
    { header: 'Номер заказа', key: 'number' },
    { header: '№', key: 'n' },
    { header: 'Позиция', key: 'title' },
    { header: 'Кол-во', key: 'qty' },
    { header: 'Цена', key: 'price' },
    { header: 'Сумма', key: 'total' }
  ];
  styleHeader(sheet);

  let rowIndex = 2;
  for (const order of orders) {
    order.items.forEach((item, i) => {
      const qty = Number(item.qty);
      const price = Number(item.price);
      sheet.addRow({
        number: order.number,
        n: i + 1,
        title: item.title,
        qty,
        price,
        total: { formula: `D${rowIndex}*E${rowIndex}`, result: qty * price }
      });
      rowIndex++;
    });
  }

  const last = rowIndex - 1;
  const grand = orders.reduce((s, o) => s + orderTotal(o), 0);
  const totalsRow = sheet.addRow({});
  totalsRow.getCell(1).value = 'Итого';
  totalsRow.getCell(6).value = { formula: `SUM(F2:F${last})`, result: grand };
  totalsRow.font = { bold: true };
  totalsRow.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFEFEFEF' } };

  sheet.getColumn('price').numFmt = MONEY_FORMAT;
  sheet.getColumn('total').numFmt = MONEY_FORMAT;
  sheet.getCell('E1').numFmt = 'General';
  sheet.getCell('F1').numFmt = 'General';
  sheet.autoFilter = `A1:F${last}`;
  applyBorders(sheet, last + 1);
  autoFitColumns(sheet);
}

async function buildOrdersWorkbook(orders) {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = 'Docs Service';
  workbook.created = new Date();
  buildSummarySheet(workbook, orders);
  buildDetailsSheet(workbook, orders);
  return workbook;
}

async function streamOrdersExcel(orders, res) {
  const workbook = await buildOrdersWorkbook(orders);
  await workbook.xlsx.write(res);
  res.end();
}

module.exports = { streamOrdersExcel, buildOrdersWorkbook, autoFitColumns };
