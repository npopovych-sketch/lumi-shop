import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.join(__dirname, 'data');
fs.mkdirSync(dataDir, { recursive: true });

const dbPath = path.join(dataDir, 'lumi.db');
const db = new DatabaseSync(dbPath);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_number TEXT NOT NULL UNIQUE,
    customer_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    email TEXT NOT NULL,
    city TEXT NOT NULL,
    delivery_method TEXT NOT NULL,
    delivery_office TEXT NOT NULL,
    payment_method TEXT NOT NULL,
    payment_status TEXT NOT NULL,
    comment TEXT DEFAULT '',
    items_total INTEGER NOT NULL,
    packaging_total INTEGER NOT NULL,
    total_amount INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'new',
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );

  CREATE TABLE IF NOT EXISTS order_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    order_id INTEGER NOT NULL,
    product_id TEXT NOT NULL,
    product_name TEXT NOT NULL,
    scent_id TEXT NOT NULL,
    scent_name TEXT NOT NULL,
    packaging_id TEXT NOT NULL,
    packaging_name TEXT NOT NULL,
    unit_price INTEGER NOT NULL,
    packaging_price INTEGER NOT NULL,
    quantity INTEGER NOT NULL,
    line_total INTEGER NOT NULL,
    FOREIGN KEY (order_id) REFERENCES orders(id) ON DELETE CASCADE
  );
`);

/**
 * Generates a readable unique Lumi order number, e.g. LUMI-2027-4812.
 */
function generateOrderNumber() {
  const randomDigits = Math.floor(1000 + Math.random() * 9000);
  const tail = String(Date.now()).slice(-2);
  return `LUMI-2027-${randomDigits}${tail}`;
}

export function createOrder(orderData) {
  let orderNumber = generateOrderNumber();
  const checkStmt = db.prepare('SELECT 1 FROM orders WHERE order_number = ?');
  while (checkStmt.get(orderNumber)) {
    orderNumber = generateOrderNumber();
  }

  db.exec('BEGIN IMMEDIATE');
  try {
    const insertOrder = db.prepare(`
      INSERT INTO orders (
        order_number, customer_name, phone, email, city,
        delivery_method, delivery_office, payment_method, payment_status,
        comment, items_total, packaging_total, total_amount, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    const info = insertOrder.run(
      orderNumber,
      orderData.customerName,
      orderData.phone,
      orderData.email,
      orderData.city,
      orderData.deliveryMethod,
      orderData.deliveryOffice,
      orderData.paymentMethod,
      orderData.paymentStatus,
      orderData.comment || '',
      orderData.itemsTotal,
      orderData.packagingTotal,
      orderData.totalAmount,
      'confirmed'
    );

    const orderId = Number(info.lastInsertRowid);
    const insertItem = db.prepare(`
      INSERT INTO order_items (
        order_id, product_id, product_name, scent_id, scent_name,
        packaging_id, packaging_name, unit_price, packaging_price,
        quantity, line_total
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of orderData.items) {
      insertItem.run(
        orderId,
        item.productId,
        item.productName,
        item.scentId,
        item.scentName,
        item.packagingId,
        item.packagingName,
        item.unitPrice,
        item.packagingPrice,
        item.quantity,
        item.lineTotal
      );
    }

    db.exec('COMMIT');
    return getOrderByNumber(orderNumber);
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export function getOrderByNumber(orderNumber) {
  const order = db
    .prepare(
      `SELECT id, order_number, customer_name, phone, email, city,
              delivery_method, delivery_office, payment_method, payment_status,
              comment, items_total, packaging_total, total_amount, status, created_at
       FROM orders WHERE order_number = ?`
    )
    .get(orderNumber);

  if (!order) return null;

  const items = db
    .prepare(
      `SELECT product_id, product_name, scent_id, scent_name,
              packaging_id, packaging_name, unit_price, packaging_price,
              quantity, line_total
       FROM order_items WHERE order_id = ?`
    )
    .all(order.id);

  return {
    orderNumber: order.order_number,
    customerName: order.customer_name,
    phone: order.phone,
    email: order.email,
    city: order.city,
    deliveryMethod: order.delivery_method,
    deliveryOffice: order.delivery_office,
    paymentMethod: order.payment_method,
    paymentStatus: order.payment_status,
    comment: order.comment,
    itemsTotal: order.items_total,
    packagingTotal: order.packaging_total,
    totalAmount: order.total_amount,
    status: order.status,
    createdAt: order.created_at,
    items: items.map((row) => ({
      productId: row.product_id,
      productName: row.product_name,
      scentId: row.scent_id,
      scentName: row.scent_name,
      packagingId: row.packaging_id,
      packagingName: row.packaging_name,
      unitPrice: row.unit_price,
      packagingPrice: row.packaging_price,
      quantity: row.quantity,
      lineTotal: row.line_total,
    })),
  };
}

export function listRecentOrders(limit = 20) {
  return db
    .prepare(
      `SELECT order_number, customer_name, city, total_amount, payment_method, payment_status, status, created_at
       FROM orders ORDER BY id DESC LIMIT ?`
    )
    .all(limit);
}
