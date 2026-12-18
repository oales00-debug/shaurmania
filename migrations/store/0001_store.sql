-- Timestamps are UTC milliseconds. Production only. Use a new EU database.
CREATE TABLE configuration (
  id INTEGER PRIMARY KEY CHECK(id=1),
  version INTEGER NOT NULL CHECK(version>0),
  settings TEXT NOT NULL CHECK(json_valid(settings))
);
CREATE TABLE menu (
  id INTEGER PRIMARY KEY CHECK(id=1),
  document TEXT NOT NULL CHECK(json_valid(document))
);
CREATE TABLE schedule (
  id INTEGER PRIMARY KEY CHECK(id=1),
  hours TEXT NOT NULL CHECK(json_valid(hours)),
  exceptions TEXT NOT NULL CHECK(json_valid(exceptions))
);
CREATE TABLE terms_versions (
  version TEXT PRIMARY KEY NOT NULL,
  translations TEXT NOT NULL CHECK(json_valid(translations)),
  createdAt INTEGER NOT NULL
);
CREATE TABLE policy_versions (
  version INTEGER PRIMARY KEY,
  document TEXT NOT NULL CHECK(json_valid(document)),
  createdAt INTEGER NOT NULL
);
CREATE TABLE staff (
  email TEXT PRIMARY KEY NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('owner','kitchen','courier'))
);
CREATE TABLE media (
  url TEXT PRIMARY KEY NOT NULL,
  width INTEGER NOT NULL, height INTEGER NOT NULL,
  createdAt INTEGER NOT NULL
);
CREATE TABLE orders (
  id TEXT PRIMARY KEY NOT NULL,
  version INTEGER NOT NULL DEFAULT 1 CHECK(version>0),
  keyHash TEXT NOT NULL UNIQUE,
  sessionHash TEXT NOT NULL,
  fingerprint TEXT NOT NULL,
  configVersion INTEGER NOT NULL,
  createdAt INTEGER NOT NULL, updatedAt INTEGER NOT NULL,
  acceptedAt INTEGER, deliveredAt INTEGER, closedAt INTEGER,
  lang TEXT NOT NULL CHECK(lang IN ('nl','uk','fr','en')),
  status TEXT NOT NULL CHECK(status IN ('new','accepted','preparing','ready','out','delivered','rejected','cancelled')),
  method TEXT NOT NULL CHECK(method IN ('card','qr')),
  subtotal INTEGER NOT NULL CHECK(subtotal>0),
  delivery INTEGER NOT NULL CHECK(delivery>=0),
  total INTEGER NOT NULL CHECK(total=subtotal+delivery),
  termsVersion TEXT NOT NULL REFERENCES terms_versions(version),
  terms TEXT NOT NULL,
  snapshot TEXT NOT NULL CHECK(json_valid(snapshot)),
  agreedAt INTEGER NOT NULL,
  eta TEXT NOT NULL, courier TEXT,
  test INTEGER NOT NULL CHECK(test=0)
);
CREATE INDEX orders_state ON orders(status,createdAt);
CREATE INDEX orders_time ON orders(createdAt DESC,id DESC);
CREATE INDEX orders_assigned ON orders(courier,status);
CREATE INDEX orders_session ON orders(sessionHash,createdAt);
CREATE INDEX orders_closed ON orders(closedAt);
CREATE TABLE contacts (
  orderId TEXT PRIMARY KEY NOT NULL REFERENCES orders(id),
  name TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL,
  lat REAL NOT NULL, lng REAL NOT NULL, extra TEXT NOT NULL
);
CREATE TABLE order_lines (
  orderId TEXT NOT NULL REFERENCES orders(id), position INTEGER NOT NULL,
  productId TEXT NOT NULL, qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 99),
  price INTEGER NOT NULL CHECK(price>=0), category TEXT NOT NULL, translations TEXT NOT NULL CHECK(json_valid(translations)),
  PRIMARY KEY(orderId, position), UNIQUE(orderId,productId)
);
CREATE TABLE payments (
  serial INTEGER PRIMARY KEY,
  orderId TEXT NOT NULL REFERENCES orders(id),
  kind TEXT NOT NULL CHECK(kind IN ('payment','refund')),
  method TEXT NOT NULL CHECK(method IN ('card','qr','cash')),
  amount INTEGER NOT NULL CHECK(amount>0),
  at INTEGER NOT NULL
);
CREATE UNIQUE INDEX one_payment ON payments(orderId) WHERE kind='payment';
CREATE INDEX payment_history ON payments(orderId,at);
CREATE INDEX payment_time ON payments(at);
CREATE TABLE events (
  serial INTEGER PRIMARY KEY,
  orderId TEXT REFERENCES orders(id),
  action TEXT NOT NULL, status TEXT, reason TEXT NOT NULL DEFAULT '',
  actor TEXT NOT NULL, at INTEGER NOT NULL,
  template TEXT CHECK(template IN ('kitchen','courier'))
);
CREATE INDEX event_log ON events(orderId,serial);
CREATE INDEX event_time ON events(at);
CREATE TABLE notifications (
  orderId TEXT PRIMARY KEY NOT NULL REFERENCES orders(id),
  state TEXT NOT NULL CHECK(state IN ('disabled','pending','sending','sent','failed','review')),
  attempts INTEGER NOT NULL DEFAULT 0, nextAt INTEGER NOT NULL
);
CREATE INDEX notification_queue ON notifications(state,nextAt);


CREATE TABLE store_control (
  id INTEGER PRIMARY KEY CHECK(id=1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
  contactDays INTEGER CHECK(contactDays BETWEEN 1 AND 3650),
  sessionKey TEXT NOT NULL CHECK(length(sessionKey)=64),
  CHECK(enabled=0 OR contactDays IS NOT NULL)
);
