const path = require('path');
const express = require('express');
const { orders: defaultOrders, STATUSES } = require('./data/orders');
const { streamOrderPdf } = require('./services/pdfService');
const { streamOrdersExcel } = require('./services/excelService');

function createApp({ orders = defaultOrders, publicDir = path.join(__dirname, 'public') } = {}) {
  const app = express();
  app.use(express.static(publicDir));

  function filterByStatus(req, res) {
    const { status } = req.query;
    if (status === undefined || status === '') return orders;
    if (typeof status !== 'string' || !STATUSES.includes(status)) {
      res.status(400).json({ error: `Неизвестный статус. Допустимо: ${STATUSES.join(', ')}` });
      return null;
    }
    return orders.filter((o) => o.status === status);
  }

  app.get('/api/orders', (req, res) => {
    const list = filterByStatus(req, res);
    if (list) res.json(list);
  });

  app.get('/api/orders/export/xlsx', async (req, res, next) => {
    try {
      const list = filterByStatus(req, res);
      if (!list) return;
      if (list.length === 0) return res.status(404).json({ error: 'Нет заказов для экспорта' });
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', 'attachment; filename="orders-report.xlsx"');
      await streamOrdersExcel(list, res);
    } catch (err) {
      next(err);
    }
  });

  app.get('/api/orders/:id', (req, res) => {
    const order = orders.find((o) => String(o.id) === req.params.id);
    if (!order) return res.status(404).json({ error: 'Заказ не найден' });
    res.json(order);
  });

  app.get('/api/orders/:id/pdf', async (req, res, next) => {
    try {
      const order = orders.find((o) => String(o.id) === req.params.id);
      if (!order) return res.status(404).json({ error: 'Заказ не найден' });
      const disposition = req.query.download ? 'attachment' : 'inline';
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${disposition}; filename="order-${order.number}.pdf"`);
      const verifyUrl = `${req.protocol}://${req.get('host')}/api/orders/${order.id}`;
      await streamOrderPdf(order, verifyUrl, res);
    } catch (err) {
      next(err);
    }
  });

  app.use((err, req, res, next) => {
    console.error(err);
    if (res.headersSent) return res.destroy();
    res.status(500).json({ error: 'Внутренняя ошибка сервера' });
  });

  return app;
}

if (require.main === module) {
  const port = process.env.PORT || 3000;
  createApp().listen(port, () => console.log(`http://localhost:${port}`));
}

module.exports = { createApp };
