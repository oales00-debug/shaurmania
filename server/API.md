# SHAURMANIA staging API

Same-origin fetch; send cookies. For JSON writes use POST and Content-Type application/json, exact Origin (browser supplies it). Status uses GET with Idempotency-Key header. All money in cents. Times are UTC epoch milliseconds. Shared exports from shared.mjs. Errors {error:string} with HTTP 4xx or 5xx.

## Shop

- GET /api/menu sets HttpOnly session cookie; returns {menu,settings,version,open,test,now}. settings is public, only put public business details in it.
- POST /api/quote {items,address,point} returns {subtotal,delivery,total,eligible,lines,open,version}. Omit both address and point to only price items.
- POST /api/orders {items:[{id,qty}],name,phone,address,point:[lat,lng],extra,lang,method:'card'|'qr',accepted:true,termsVersion,total,version} requires Idempotency-Key header (random UUID). HTTP 201 or replay 200 {order}.
- GET /api/status with same cookie and Idempotency-Key returns {order}. HTTP 404 if no matching order.
- Error codes INPUT, SESSION, CONFLICT (key reused for different order), CHANGED (stale total, availability, terms or version), MINIMUM, CLOSED, ADDRESS (zone or invalid address), GEO_UNAVAILABLE, RATE_LIMIT, FORBIDDEN, NOT_FOUND, UNAVAILABLE.
- Test address: Grote Markt 1, 2000 Antwerpen. In local tests use point [51.2211,4.3997]. Real requests check the server-side witness from Digitaal Vlaanderen.

## Order

- {id,version,createdAt,updatedAt,acceptedAt,deliveredAt,closedAt,status,lang,method,subtotal,delivery,total,lines:[{id,qty,price,category,text:{nl:{name,...},uk,...}}],eta,termsVersion,terms,agreedAt,paidAt,paidMethod,refunded,payments:[{kind:'payment'|'refund',amount,method,at}],test}. terms is the accepted language's terms text. Absent timestamps are null.
- Customer and owner also receive name,phone,address,point,extra at top level until redaction. Kitchen sees no contact data. Assigned courier sees contact only while ready/out.
- Internal only: courier (email), notification ('pending','sending','sent','failed','review','disabled'), events [{at,action,actor,status,reason}], prints {kitchen:number,courier:number}.
- States: new → accepted → preparing → ready → out → delivered. New may be rejected. Cancelling transitions to cancelled. An order must be assigned before out. Confirm payment separately, before marking delivered.

## Admin

- GET /api/admin/state returns {menu,settings,version,open,test,now,user:{email,role},users:[{email,role}],orders:[order],photos:[url],audit:[{at,action,actor,orderId,reason}]}. role owner, kitchen, courier. Owner may act as courier. Kitchen can see a list of assignable couriers, limited order fields and change availability, pause/closed/eta. Couriers see only their assigned active orders.
- POST /api/admin/config {version,settings?,menu?,users?} full replacement for supplied fields, returns {version}. Version mismatch 409 CHANGED. Owner account from environment cannot be removed/demoted.
- POST /api/admin/orders/:id {version,action,...} returns {order,copy?}. Version mismatch 409 CHANGED. Refresh after mutations. Actions and extra fields:
  - status: status, eta? (string), reason (required for rejected/cancelled)
  - assign: courier email
  - pay: method card/qr/cash (entire outstanding total)
  - correct: method, reason (correct payment method, no additional payment)
  - refund: amount (cents), reason
  - print: template kitchen/courier. Copy=true from second attempt. Does not confirm physical printing. Courier print requires assignment and active delivery.
  - retry: owner only, reason, to manually retry a notification after checking for duplicates.
  - redact: owner only, reason, removes contact on terminal order.
  - contact: owner only, reason, name,phone,address,point,extra for corrected contact.
- POST /api/admin/photo raw body image/webp (browser must re-encode JPEG/PNG/WebP), <= 1 MiB, max 2048 x 2048, returns {url} under /media/; immutable filenames.
- GET /media/:filename open read, immutable.
- HTML/CSS/JS under /admin/ must only be served through guarded Worker.

## Local adapter (Node 24, only bind to loopback)

Import {local} from './server/local.mjs'. local({file=':memory:',now=()=>Date.now(),identity=request=>({email:'owner@test.local',role:'owner'}),geo?,assets:async request=>Response}) returns {fetch:async request=>Response,close(),db}. No Access fallback exists in the deployed Worker. For local role previews use owner@test.local, kitchen@test.local and courier@test.local. Local sales are tests and never contact Telegram. Set a fixed open time in the local launcher for interactive demos.

The local adapter resolves roles from SQLite by email. It ignores supplied role strings. Its default geo fixture recognises only Grote Markt 1, 2000 Antwerpen at the centre coordinates. A custom geo function accepts the full address and returns an array of {address,point}. Test sessions expire after 24 hours and use a process-specific key. On a restart create a new test session. Do not bind a local preview to the LAN.

The state endpoint paginates at 50 orders. While nextCursor is non-null, issue another request with ?before= plus the URL-encoded cursor. Combine pages by order id. The latest 200 administrative actions are included separately as audit. Each order includes snapshot {min,free,fee,business,eta,agreement} alongside the order's language-specific terms. Never label preview revenue as real sales.

## Isolated Cloudflare staging

1. Prepare a dedicated staging hostname and Cloudflare Access application protecting the entire staging site, including /admin and /api/admin. Limit access to the named testers. Configure the issuer (https://TEAM.cloudflareaccess.com, without trailing slash), application audience and owner email. The Worker additionally verifies the signed assertion on every admin request. Do not reuse the production Worker, routing, database, KV namespace or Telegram credentials.
2. Create an EU-jurisdiction staging D1 database and a staging KV namespace. Replace the two placeholder IDs in a local configuration copy. Bind DB, MEDIA, ASSETS (allowlisted public folder) and LIMIT (use a unique namespace on the account). Set MODE=staging, APP_ORIGIN to the exact HTTPS origin without a trailing slash, ACCESS_ISSUER, ACCESS_AUD and OWNER_EMAIL. Configure a separate hostname route. Keep workers.dev and preview URLs disabled. Do not deploy the template as-is.
3. Use Workers Secrets for SESSION_SECRET (32+ random characters) and, only if required for a separate test chat, TEST_BOT_TOKEN and TEST_CHAT_ID. Omitting the Telegram secrets disables notifications without blocking purchases. Network timeouts put alerts into review. A scheduled handler retries confirmed rejections every five minutes and expires test contacts using CONTACT_DAYS (default seven, including abandoned tests). This period is a staging-only test setting.
4. Run node --test order.test.mjs on Node 24, build the public files and verify that no source configs, credentials, local adapters or database files appear there. Apply the migration to the dedicated staging DB via Wrangler D1 migrations. Only deploy to the isolated application. Check the first owner login, API restrictions, status retrieval, role visibility, duplicate key contention, media upload and print preview. Verify actual D1 and Access behaviour separately from the SQLite harness.
5. To roll back, restore the previous staging Worker version on the same staging DB after verifying schema compatibility. Preserve all D1 data and take a protected backup before any migration. Never reset a shared DB or point a production domain at this staging build. This code cannot be switched to live mode by changing MODE. The schema deliberately restricts orders to test=1.
