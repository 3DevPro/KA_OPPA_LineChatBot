# KA_OPPA_LineChatBot

LINE chatbot for **เก็บตก KepTok** (ทีม KA OPPA, Case SDGs): จอง Surprise Box ขนมเหลือท้ายวันในราคาที่ลดจากปกติ จากร้านใกล้บ้านผ่านแชท และรับแจ้งเตือนเมื่อร้านที่ติดตามลงกล่องใหม่

Every listing is one shop's **Surprise Box**: the shop packs whatever is left that day, and buyers cannot pick items. This moves slow sellers too, and nobody skips the full-price item to wait for its discount. `orig` is the box's value at normal prices. Each shop sets its own `price`; the only rule is that it is below `orig`, so no copy promises a fixed discount.

Runs on Cloudflare Workers with a D1 database. The shops are fictional and no money changes hands.

**Live:** add LINE **@279smimb** (https://line.me/R/ti/p/@279smimb). Webhook: `https://ka-oppa-linechatbot.gowat-web.workers.dev/webhook`. LINE provider: KA OPPA, channel ID 2013300974.

## What the bot does

| User does                                        | Bot replies                                                                   |
| ------------------------------------------------ | ----------------------------------------------------------------------------- |
| Taps **ใกล้ฉัน**                                   | Quick replies for 4 areas (อารีย์, สามย่าน, รังสิต, บางรัก) and "send my location"  |
| Picks an area or shares a location               | Carousel of discounted items, nearest first for a location                    |
| Taps **จองเลย** → **ยืนยัน**                       | Takes one unit of stock and returns a 4-character pickup code                 |
| Taps **การจองของฉัน**                             | Active reservations, each with a cancel button (cancelling returns the stock) |
| Taps **ติดตามร้านนี้**                               | Follows the shop; when it posts new stock the bot pushes the item             |
| Taps **ร้านโปรด**                                 | Items from followed shops                                                     |
| Asks "เก็บตกคืออะไร", "SDGs", "วิธีใช้", "ค่าธรรมเนียม" | Keyword answers from `src/faq.ts`                                             |

## Layout

```
src/index.ts      routes: POST /webhook, POST /api/listings, GET /health; /img/* is static
src/line.ts       signature check (HMAC-SHA256) and LINE reply/push/multicast
src/bot.ts        event → replies
src/db.ts         D1 queries; reservation takes stock with a guarded UPDATE, so it never oversells
src/flex.ts       Flex Message cards
src/faq.ts        keyword answers
migrations/       schema and the 8 demo shops
public/img/       card photos (Wikimedia Commons, credits in the KepTok web repo)
design/richmenu.html     the rich menu design (2500x1686); scripts/render-richmenu.mjs renders it to assets/richmenu.jpg
assets/logo.png          LINE profile image (scripts/make-logo.py)
scripts/line-setup.mjs   sets the webhook URL, tests it, installs the rich menu
test/             Vitest in the Workers runtime with a local D1
```

## Develop

```sh
npm install
npm test          # 11 tests: signature, webhook, search, reservations (incl. last-unit race), follow + push, FAQ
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

## Posting Surprise Boxes (shop back office)

```sh
curl -X POST https://<worker>/api/listings \
  -H "Authorization: Bearer $ADMIN_KEY" -H "content-type: application/json" \
  -d '{"shop":"แป้งนุ่ม","area":"รังสิต","cat":"bakery","orig":120,"price":49,"qty":3,"from":"20:00","to":"21:00","lat":13.989,"lng":100.617,"img":"cakes"}'
```

`qty` is the number of boxes and `title` defaults to "Surprise Box". Everyone following that shop gets a LINE push. Push messages count against the Official Account's monthly free quota; replies do not.
