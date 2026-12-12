import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { createOrder, getOrderByNumber, listRecentOrders } from './db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const PORT = Number(process.env.PORT || 3001);

app.use(cors());
app.use(express.json({ limit: '1mb' }));

// Authoritative server-side catalog pricing (prevents client price tampering)
const CATALOG_PRODUCTS = {
  'kozlyk-2027': {
    id: 'kozlyk-2027',
    name: 'Свічка «Козлик» (2027 — Рік Кози)',
    basePrice: 680,
  },
};

const CATALOG_SCENTS = {
  'mandarin-pine': 'Мандарин та сосна',
  'caramel-popcorn': 'Карамельний попкорн',
  vanilla: 'Ваніль',
};

const CATALOG_PACKAGING = {
  'eco-kraft': { name: 'Еко крафт - коробка', price: 0 },
  'festive-box': { name: 'Святкова коробка', price: 120 },
  'wooden-chest': { name: 'Дерев’яна скринька', price: 240 },
};

function isPaymentGatewayConfigured() {
  return Boolean(
    process.env.LIQPAY_PUBLIC_KEY && process.env.LIQPAY_PRIVATE_KEY
  ) || Boolean(process.env.MONOBANK_TOKEN) || Boolean(
    process.env.WAYFORPAY_MERCHANT_ACCOUNT && process.env.WAYFORPAY_SECRET_KEY
  );
}

app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'lumi-candle-api',
    database: 'sqlite',
    paymentGatewayConnected: isPaymentGatewayConfigured(),
    novaPoshtaApiConnected: Boolean(process.env.NOVA_POSHTA_API_KEY),
  });
});

app.get('/api/orders', (_req, res) => {
  try {
    res.json({ orders: listRecentOrders(25) });
  } catch (err) {
    console.error('Failed to list orders:', err);
    res.status(500).json({ error: 'Не вдалося отримати список замовлень.' });
  }
});

app.get('/api/orders/:orderNumber', (req, res) => {
  try {
    const order = getOrderByNumber(req.params.orderNumber);
    if (!order) {
      return res.status(404).json({ error: 'Замовлення з таким номером не знайдено.' });
    }
    res.json({ order });
  } catch (err) {
    console.error('Failed to fetch order:', err);
    res.status(500).json({ error: 'Помилка сервера при завантаженні замовлення.' });
  }
});

app.post('/api/orders', (req, res) => {
  try {
    const body = req.body || {};
    const errors = {};

    const customerName = String(body.customerName || '').trim();
    const phone = String(body.phone || '').trim();
    const email = String(body.email || '').trim();
    const city = String(body.city || '').trim();
    const deliveryMethod = String(body.deliveryMethod || '').trim();
    const deliveryOffice = String(body.deliveryOffice || '').trim();
    const paymentMethod = String(body.paymentMethod || '').trim();
    const comment = String(body.comment || '').trim().slice(0, 1000);
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (customerName.length < 2) {
      errors.customerName = 'Вкажіть ім’я та прізвище (мінімум 2 символи).';
    }
    const digitsOnly = phone.replace(/\D/g, '');
    if (digitsOnly.length < 10 || digitsOnly.length > 13) {
      errors.phone = 'Введіть коректний номер телефону (наприклад, +380683922255).';
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      errors.email = 'Введіть коректну електронну пошту.';
    }
    if (city.length < 2) {
      errors.city = 'Вкажіть місто доставки.';
    }
    if (!['nova_poshta_branch', 'nova_poshta_postomat'].includes(deliveryMethod)) {
      errors.deliveryMethod = 'Оберіть спосіб доставки Новою поштою.';
    }
    if (deliveryOffice.length < 1) {
      errors.deliveryOffice = 'Вкажіть номер відділення або поштомата Нової пошти.';
    }
    if (!['cod', 'online'].includes(paymentMethod)) {
      errors.paymentMethod = 'Оберіть спосіб оплати.';
    }
    if (rawItems.length === 0) {
      errors.items = 'Кошик порожній — додайте хоча б одну свічку.';
    }

    if (Object.keys(errors).length > 0) {
      return res.status(400).json({
        error: 'Перевірте правильність заповнення форми замовлення.',
        fields: errors,
      });
    }

    const normalizedItems = [];
    let itemsTotal = 0;
    let packagingTotal = 0;

    for (const raw of rawItems) {
      const product = CATALOG_PRODUCTS[raw.productId];
      const scentName = CATALOG_SCENTS[raw.scentId];
      const packaging = CATALOG_PACKAGING[raw.packagingId];
      const quantity = Math.max(1, Math.min(99, Math.floor(Number(raw.quantity) || 1)));

      if (!product || !scentName || !packaging) {
        return res.status(400).json({
          error: 'У кошику виявлено невідому позицію товару або пакування.',
        });
      }

      const lineCandleSum = product.basePrice * quantity;
      const linePackSum = packaging.price * quantity;
      const lineTotal = lineCandleSum + linePackSum;

      itemsTotal += lineCandleSum;
      packagingTotal += linePackSum;

      normalizedItems.push({
        productId: product.id,
        productName: product.name,
        scentId: raw.scentId,
        scentName,
        packagingId: raw.packagingId,
        packagingName: packaging.name,
        unitPrice: product.basePrice,
        packagingPrice: packaging.price,
        quantity,
        lineTotal,
      });
    }

    const totalAmount = itemsTotal + packagingTotal;
    const gatewayConnected = isPaymentGatewayConfigured();

    // Honest payment status: never pretend an online transaction succeeded without a real gateway
    const paymentStatus =
      paymentMethod === 'cod'
        ? 'cod_on_delivery'
        : gatewayConnected
          ? 'awaiting_gateway_redirect'
          : 'awaiting_gateway_integration';

    const savedOrder = createOrder({
      customerName,
      phone,
      email,
      city,
      deliveryMethod,
      deliveryOffice,
      paymentMethod,
      paymentStatus,
      comment,
      itemsTotal,
      packagingTotal,
      totalAmount,
      items: normalizedItems,
    });

    // Optional webhook / Telegram notification hook if configured via .env
    // if (process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID) { ... }

    res.status(201).json({
      order: savedOrder,
      gatewayConnected,
      message:
        paymentMethod === 'online' && !gatewayConnected
          ? 'Замовлення збережено в базі даних. Платіжний шлюз наразі не підключений — менеджер надішле реквізити або посилання на оплату після підтвердження.'
          : 'Замовлення успішно створено та збережено.',
    });
  } catch (err) {
    console.error('Order creation error:', err);
    res.status(500).json({ error: 'Внутрішня помилка сервера при збереженні замовлення.' });
  }
});

// Integration endpoint placeholder for LiqPay / Monobank Acquiring / WayForPay
app.post('/api/payments/create-session', (req, res) => {
  if (!isPaymentGatewayConfigured()) {
    return res.status(501).json({
      connected: false,
      error:
        'Платіжний сервіс (LiqPay / Monobank / WayForPay) не підключений у змінних середовища.',
      requiredEnv: [
        'LIQPAY_PUBLIC_KEY & LIQPAY_PRIVATE_KEY',
        'OR MONOBANK_TOKEN',
        'OR WAYFORPAY_MERCHANT_ACCOUNT & WAYFORPAY_SECRET_KEY',
      ],
    });
  }

  // Real gateway session initialization goes here once API keys are configured.
  return res.status(501).json({
    connected: true,
    message: 'Підключіть SDK обраного провайдера у server/index.js.',
  });
});

// Serve built production frontend if dist exists
const distDir = path.join(__dirname, '..', 'dist');
if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api/')) return next();
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, () => {
  console.log(`Lumi backend API listening on http://localhost:${PORT}`);
});
