const longTitles = [
  'Профессиональная механическая клавиатура с programmable-подсветкой и съёмным кабелем USB-C',
  'Монитор 27 дюймов IPS с разрешением 2560x1440, частотой 165 Гц и поддержкой HDR400',
  'Беспроводная эргономичная мышь с тихими кнопками, сенсором 16000 DPI и зарядной подставкой',
  'Игровое кресло с регулируемой поясничной поддержкой, 4D-подлокотниками и обивкой из эко-кожи',
  'Док-станция Thunderbolt 4 с двумя портами HDMI, гигабитной сетью и питанием 96 Вт для ноутбука'
];

function buildLargeItems() {
  const items = [];
  for (let i = 1; i <= 28; i++) {
    const long = i % 3 === 0;
    items.push({
      title: long ? longTitles[(i / 3 - 1) % longTitles.length] : `Товар ${i}: ${['Кабель', 'Адаптер', 'Коврик', 'Подставка', 'Чехол'][i % 5]}`,
      qty: (i % 4) + 1,
      price: 350 + i * 125.5
    });
  }
  return items;
}

const orders = [
  {
    id: 1,
    number: 'INV-2026-001',
    date: '2026-12-01',
    customer: { name: 'Иванов Иван Иванович', email: 'ivanov@example.com' },
    status: 'new',
    items: [
      { title: 'Ноутбук', qty: 2, price: 75000 },
      { title: 'Сумка для ноутбука', qty: 2, price: 2490.5 },
      { title: 'Мышь беспроводная', qty: 3, price: 1290 }
    ]
  },
  {
    id: 2,
    number: 'INV-2026-002',
    date: '2026-12-03',
    customer: { name: 'ООО «Ромашка» (Петрова Анна Сергеевна)', email: 'anna.petrova@example.com' },
    status: 'paid',
    items: buildLargeItems()
  },
  {
    id: 3,
    number: 'INV-2026-003',
    date: '2026-12-05',
    customer: { name: 'Сидоров Пётр Алексеевич', email: 'sidorov@example.com' },
    status: 'cancelled',
    items: [
      { title: 'Смартфон', qty: 1, price: 49990 },
      { title: 'Защитное стекло', qty: 1, price: 790 }
    ]
  },
  {
    id: 4,
    number: 'INV-2026-004',
    date: '2026-12-10',
    customer: { name: 'Кузнецова Мария Дмитриевна', email: 'kuznetsova@example.com' },
    status: 'paid',
    items: [
      { title: 'Планшет 10 дюймов', qty: 1, price: 31990 },
      { title: 'Чехол-книжка', qty: 1, price: 1190 },
      { title: 'Стилус', qty: 2, price: 2450 },
      { title: 'Зарядное устройство 30 Вт с кабелем USB-C длиной 2 метра в оплётке', qty: 1, price: 1590 }
    ]
  }
];

const STATUSES = ['new', 'paid', 'cancelled'];
const STATUS_LABELS = { new: 'Новый', paid: 'Оплачен', cancelled: 'Отменён' };

function orderTotal(order) {
  return order.items.reduce((sum, item) => sum + Number(item.qty) * Number(item.price), 0);
}

module.exports = { orders, STATUSES, STATUS_LABELS, orderTotal };
