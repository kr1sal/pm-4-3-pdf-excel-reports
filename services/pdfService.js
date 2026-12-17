const path = require('path');
const PDFDocument = require('pdfkit');
const QRCode = require('qrcode');
const { STATUS_LABELS, orderTotal } = require('../data/orders');

const FONTS_DIR = path.join(__dirname, '..', 'fonts');
const MARGIN = 40;
const FOOTER_RESERVE = 30;
const COLUMNS = [
  { key: 'n', title: '№', width: 30, align: 'left' },
  { key: 'title', title: 'Наименование', width: 255, align: 'left' },
  { key: 'qty', title: 'Кол-во', width: 55, align: 'right' },
  { key: 'price', title: 'Цена', width: 85, align: 'right' },
  { key: 'sum', title: 'Сумма', width: 90, align: 'right' }
];
const CELL_PAD = 5;

const money = (value) =>
  `${Number(value).toLocaleString('ru-RU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₽`;

function drawTableHeader(doc, y) {
  const tableWidth = COLUMNS.reduce((s, c) => s + c.width, 0);
  doc.rect(MARGIN, y, tableWidth, 24).fill('#1f1f1f');
  doc.fillColor('#ffffff').font('Bold').fontSize(10);
  let x = MARGIN;
  for (const col of COLUMNS) {
    doc.text(col.title, x + CELL_PAD, y + 7, { width: col.width - CELL_PAD * 2, align: col.align, lineBreak: false });
    x += col.width;
  }
  doc.fillColor('#000000');
  return y + 24;
}

async function streamOrderPdf(order, verifyUrl, res, options = {}) {
  const fontsDir = options.fontsDir || FONTS_DIR;
  const qrBuffer = await QRCode.toBuffer(verifyUrl, { width: 140, margin: 1 });

  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGIN,
    bufferPages: true,
    info: { Title: `Счёт ${order.number}`, Author: 'Docs Service' }
  });
  doc.registerFont('Regular', path.join(fontsDir, 'regular.ttf'));
  doc.registerFont('Bold', path.join(fontsDir, 'bold.ttf'));

  const finished = new Promise((resolve, reject) => {
    res.on('finish', resolve);
    res.on('close', resolve);
    res.on('error', reject);
    doc.on('error', reject);
  });
  doc.pipe(res);

  const pageWidth = doc.page.width;
  const tableWidth = COLUMNS.reduce((s, c) => s + c.width, 0);
  const bottomLimit = () => doc.page.height - doc.page.margins.bottom - FOOTER_RESERVE;

  doc.font('Bold').fontSize(20).text(`Счёт ${order.number}`, MARGIN, MARGIN, { width: 360, lineBreak: false });
  doc.font('Regular').fontSize(11);
  doc.text(`Дата: ${order.date}`, MARGIN, MARGIN + 34, { width: 360 });
  doc.text(`Клиент: ${order.customer.name}`, MARGIN, MARGIN + 52, { width: 360 });
  doc.text(`Email: ${order.customer.email}`, { width: 360 });
  doc.font('Bold').text(`Статус: ${STATUS_LABELS[order.status] || order.status}`, { width: 360 });

  const qrSize = 100;
  const qrX = pageWidth - MARGIN - qrSize;
  doc.image(qrBuffer, qrX, MARGIN, { width: qrSize, height: qrSize });
  doc.font('Regular').fontSize(8).fillColor('#444444')
    .text('Проверить заказ', qrX, MARGIN + qrSize + 2, { width: qrSize, align: 'center', lineBreak: false });
  doc.fillColor('#000000');

  let y = Math.max(doc.y, MARGIN + qrSize + 24) + 16;
  y = drawTableHeader(doc, y);

  doc.font('Regular').fontSize(10);
  order.items.forEach((item, index) => {
    const qty = Number(item.qty);
    const price = Number(item.price);
    const cells = {
      n: String(index + 1),
      title: item.title,
      qty: String(qty),
      price: money(price),
      sum: money(qty * price)
    };
    const titleCol = COLUMNS[1];
    const textHeight = doc.heightOfString(cells.title, { width: titleCol.width - CELL_PAD * 2 });
    const rowHeight = Math.max(textHeight + 10, 22);

    if (y + rowHeight > bottomLimit()) {
      doc.addPage();
      y = drawTableHeader(doc, doc.page.margins.top);
      doc.font('Regular').fontSize(10);
    }

    if (index % 2 === 1) {
      doc.rect(MARGIN, y, tableWidth, rowHeight).fill('#f1f1f1');
      doc.fillColor('#000000');
    }
    let x = MARGIN;
    for (const col of COLUMNS) {
      doc.text(cells[col.key], x + CELL_PAD, y + 5, { width: col.width - CELL_PAD * 2, align: col.align });
      x += col.width;
    }
    doc.moveTo(MARGIN, y + rowHeight).lineTo(MARGIN + tableWidth, y + rowHeight)
      .lineWidth(0.5).strokeColor('#cccccc').stroke();
    y += rowHeight;
  });

  const totalBlockHeight = 50;
  if (y + 20 + totalBlockHeight > bottomLimit()) {
    doc.addPage();
    y = doc.page.margins.top;
  }
  y += 20;
  doc.font('Bold').fontSize(14).fillColor('#000000')
    .text(`Итого к оплате: ${money(orderTotal(order))}`, MARGIN, y, { width: tableWidth, align: 'right' });

  const { start, count } = doc.bufferedPageRange();
  for (let i = start; i < start + count; i++) {
    doc.switchToPage(i);
    const savedBottom = doc.page.margins.bottom;
    doc.page.margins.bottom = 0;
    doc.font('Regular').fontSize(9).fillColor('#666666').text(
      `Страница ${i + 1} из ${count}`,
      MARGIN,
      doc.page.height - 30,
      { align: 'center', width: pageWidth - MARGIN * 2, lineBreak: false }
    );
    doc.page.margins.bottom = savedBottom;
  }

  doc.end();
  await finished;
}

module.exports = { streamOrderPdf };
