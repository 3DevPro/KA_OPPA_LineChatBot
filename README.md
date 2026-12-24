# KA_OPPA_LineChatBot

LINE chatbot for **เก็บตก KepTok** (ทีม KA OPPA, Case SDGs): ซื้อขาย Surprise Box อาหารและขนมเหลือท้ายวันในและรอบ มธ. รังสิต ผ่านแชท ร้านซ่อนชื่อหรือบริจาคได้ ลูกค้ารับเองหรือให้ไรเดอร์นักศึกษาส่ง

Every listing is one shop's **Surprise Box**: the shop packs whatever is left that day, and buyers cannot pick items. This moves slow sellers too, and nobody skips the full-price item to wait for its discount. `orig` is the box's value at normal prices. Each shop sets its own `price`; the only rule is that it is below `orig`, so no copy promises a fixed discount.

Runs on Cloudflare Workers with a D1 database. The shops are fictional and no money changes hands.

**Live:** add LINE **@279smimb** (https://line.me/R/ti/p/@279smimb). Webhook: `https://ka-oppa-linechatbot.gowat-web.workers.dev/webhook`. LINE provider: KA OPPA, channel ID 2013300974.

## What the bot does

One Official Account, three modes. Each has its own rich menu, and a blue tile (or typing โหมดลูกค้า / โหมดร้านค้า / โหมดไรเดอร์) switches between them. Anyone can try all three.

**Customer**

| User does                                                           | Bot replies                                                                                           |
| ------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Taps **ใกล้ฉัน**, then a zone (ใน มธ., เชียงราก, ตลาดไท) or a location | Carousel of discounted boxes, nearest first for a location                                            |
| Taps **จองเลย**                                                     | Choice of pickup at the shop or a student rider, each with its total                                  |
| Picks the rider                                                     | Asks for a zone or location within 8 km of campus, shows food + fee, then books                       |
| Taps **การจองของฉัน**                                                | Active bookings with cancel buttons. A delivery a rider has taken can be cancelled only after 2 hours |
| Taps **ติดตาม** / **ร้านโปรด**                                        | Follows a shop, gets a push when it posts; lists boxes from followed shops                            |
| Asks a question                                                     | Keyword answers from `src/faq.ts`                                                                     |

**Shop** (each tester looks after one of the fictional shops)

| User does                           | Bot replies                                                                        |
| ----------------------------------- | ---------------------------------------------------------------------------------- |
| Taps **ลงขาย**                      | Boxes → price → pickup time → review card with the show/hide name switch → publish |
| Taps **บริจาค**                      | Boxes → drop-off point. Closes at 21:00 Bangkok time                               |
| Types a customer's 4-character code | Confirms the pickup                                                                |
| Taps **ยอดวันนี้**                     | Booked, waiting, delivered by rider, donated, income after commission              |

**Rider** (declares a driving licence first)

| User does                            | Bot replies                                                                         |
| ------------------------------------ | ----------------------------------------------------------------------------------- |
| Taps **งานส่ง**                       | Open jobs. One job at a time; the first to accept gets it, and the customer is told |
| Types the customer's code on arrival | Closes the job and adds the rider's share                                           |
| Taps **รายได้**                       | Today's and total income                                                            |

### Hidden shop names

A shop that hides its name appears as "ร้านใน มธ." or "ร้านแถวเชียงราก" with a neutral photo, no distance, no follow button and no push. A customer who picks up sees the name after booking, because they have to find the shop. A customer who chose a rider never sees it. The rider sees it after accepting.

### Numbers to confirm

`src/config.ts` holds the delivery fee (฿20), the rider's share (฿15) and the commission (15%). The first two are placeholders, as are the donation points.

## Layout

```
src/index.ts      routes: POST /webhook, POST /api/listings, GET /api/stats, GET /health; /img/* is static
src/line.ts       signature check (HMAC-SHA256) and LINE reply/push/multicast
src/bot.ts        event → replies, customer mode
src/shop.ts       shop mode
src/rider.ts      rider mode
src/config.ts     zones, fees, limits
src/db.ts         D1 queries; reservation takes stock with a guarded UPDATE, so it never oversells
src/flex.ts       Flex Message cards
src/faq.ts        keyword answers
migrations/       schema and the demo shops
public/img/       card photos (Wikimedia Commons, credits in the KepTok web repo)
design/richmenu.html     the three rich menus (2500x1686); scripts/render-richmenu.mjs renders them to assets/
design/deck/phone.html   phone pictures for the pitch deck; scripts/render-deck.mjs fills them with real bot replies
assets/logo.png          LINE profile image (scripts/make-logo.py)
scripts/line-setup.mjs   sets the webhook URL, tests it, installs the rich menus
test/             Vitest in the Workers runtime with a local D1
```

## Develop

```sh
npm install
npm test          # signature, webhook, modes, hidden names, last-unit and rider races, donations, stats
npm run check     # format, lint, types
```

## Deploy

Needs the `cf` CLI (`npm i -g cf`) and a LINE Messaging API channel.

1. Copy `.dev.vars.example` to `.dev.vars` and fill in the channel secret, a long-lived channel access token, and any random `ADMIN_KEY`. `.dev.vars` is git-ignored.
2. `cf auth login`
3. `cf deploy --secrets-file .dev.vars` (creates the `keptok-bot-db` D1 database on first deploy)
4. `cf d1 list`, then `cf d1 migrations apply <database-id>` to create the tables and demo shops
5. `node scripts/line-setup.mjs https://ka-oppa-linechatbot.<account>.workers.dev`
6. In LINE Official Account Manager → Response settings: turn **Webhook** on and **Auto-reply** off

## Public totals

`GET /api/stats` returns the last 30 Bangkok days for the website's dashboard: boxes booked and received, sales, pickup vs rider, donated boxes, rider income, and boxes from named vs hidden shops. It carries no shop, customer or rider data. Bookings on the retired shops from before the Thammasat pilot are left out.

## Posting from outside LINE

```sh
curl -X POST https://<worker>/api/listings \
  -H "Authorization: Bearer $ADMIN_KEY" -H "content-type: application/json" \
  -d '{"shop":"ขนมบ้านยาย","area":"เชียงราก","cat":"dessert","orig":60,"price":29,"qty":3,"from":"18:00","to":"19:00","lat":14.0553,"lng":100.5928,"img":"thai-sweets-vendor","show_name":true}'
```

`qty` is the number of boxes and `title` defaults to "Surprise Box". Followers get a LINE push unless `show_name` is false. A posted box sells only on the day it was posted; the seeded demo boxes stay. Push messages count against the Official Account's monthly free quota; replies do not.
