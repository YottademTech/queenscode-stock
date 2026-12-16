# Stock count app

Count stock from phone photos. Claude reads each photo, a person checks the numbers, and the
confirmed count is written to the stock Google Sheet. Product photos are stored in Google Drive.

```
web/           React app (Vite + TypeScript) for phones
apps-script/   Code.gs: the backend, pasted into the Sheet's Apps Script project
server/        Not in this repository: the stock server, checked out from queenscode-stock-api. See "The stock server".
```

The data contract (tabs and columns) is in `STOCK_APP_BRIEF.md`. The app adds columns G to W to
Products and one hidden tab, `App_Requests`.

## What Claude records about a product

Claude is told to keep everything it can read on the pack, because the shop does not yet know
which details it will need. Each product row holds: name, size, barcode, category, expiry date,
product photo link, brand, variant, description, batch number, manufacture date, manufacturer,
country of origin, ingredients, directions, **Other details** (any other fact, one per line, such
as claims, warnings or registration numbers) and **Label text** (all legible text, word for word).
Claude leaves a field empty when the photo does not show it.

Each row also has a **QR code** column for what a QR code on the pack holds. Claude is not asked
for it, because a photo cannot be relied on to decode one: staff type, paste or scan it in. Like
the barcode, it is optional.

Product photos, photo counts and Details only are read by Claude until the admin switches them to
the shop's Mac (Admin → Overview → **Who reads photos**, or the desktop app). On the Mac they are
read by the same free model that reads a hover count's close-ups, at no cost, and Admin → Overview
counts each as an image read by Pro Vision. While the Mac is off the app says so, and sends the photo
to Claude instead only where the admin ticked that. Switch back to Claude for the times the Mac is
not serving its model.

## Product photos

A product can hold up to 10 photos, so each person can check what matters to them: the front, the
sides, the top, the base. On a product's page they show one at a time across the full width; swipe,
or use the arrows or dots. The camera and upload buttons add photos (upload takes several at once),
and the X on a photo removes it. Nothing changes until **Save product** is tapped.

The links are kept in the Products tab's photo column (I), one per line; the first is the one the
product list shows. A removed photo goes to the Google Drive trash, where it can be restored for 30
days. Until the new Apps Script is published, the app keeps one photo per product, as before.

## Prices

A product's selling price per piece is set by the person reviewing products, never by Claude: on the
product's page (saved with **Save product**), or on the Adjustments screen once a product is chosen.
On Adjustments the price has its own **Save price**, so changing a price never records a stock
adjustment. Leaving the price empty means it is not decided yet.

How it is kept, ready to move into a database:

- **Products!V Price**: a number in the currency's major unit (25.50 means GH₵ 25.50, not pesewas),
  formatted with two decimals. Empty when there is no price. Maps to a `numeric(12,2)` column.
- **Products!W Currency**: the ISO 4217 code, such as `GHS`. Empty when there is no price. In the
  Sheet it can only be picked from the Currencies tab. Maps to a foreign key to `currencies.code`.
- **Currencies tab**: Code (ISO 4217), Name, Short name (what a till or receipt shows, such as
  GH₵) and Decimals (2 for cedis, 0 for CFA francs). It starts with GHS, USD, EUR, GBP, NGN, XOF,
  ZAR, CNY and AED; add rows to offer more. Maps to a `currencies` table keyed on the code.

The product code (column A) stays the key every tab refers to. The server checks a price against
its currency: no negative amounts, and no more decimals than the currency has.

## Auto-snap counting

In the camera's photo set mode (**Stock, front, back**, or **Photo set** where video counting is
offered), with **Auto on**, the stock photo takes itself: hold
the phone steady over one product's stock, the ring around the button fills, and the photo is
taken with a beep. That photo is counted straight away, and the count shows in the camera with a
second sound, while the front, back and barcode are taken by hand. **Retake** throws the stock
photo away; **Auto off** leaves the button to the counter. The beep is per photo, not per item.

- The stock photo is counted on its own first, then again with its detail photos when **Next** is
  tapped. If the two counts disagree, the rows are marked Low with both numbers in the note. With
  no detail photos, the first count is the answer and no second request is made.
- After a photo, the camera waits for the picture to change before it takes another, so the same
  stock is not taken twice. Only the stock photo is automatic.
- The steadiness limits in `web/src/count/autoSnap.ts` were set on simulated footage, not on
  phones. Tune them there if it fires too early or too late.
- An iPhone with its ring switch on silent makes no sound; the screen shows the same thing.

## Counting from a video

For stock that is put down any way (rows behind rows, pieces lying down, small piles), one photo
hides part of it. Choose **Video set** in the camera. Then, for one product at a time:

1. Tap the red button and move the phone slowly around the stock for a few seconds: from the
   front, from above, from the sides. Pause a moment at each angle. Tap again to stop (it stops by
   itself after 15 seconds).
2. The camera switches to step 2 and asks for three close-ups of one item, one at a time: the
   front, the back, the barcode.
3. After the third photo the product is sent for counting by itself, and the camera is back at
   step 1, ready for the next product's video.

In step 2, **Finish** sends the product with fewer photos (for example, when it has no barcode),
and **Cancel** drops its video and photos and starts it again. The choice between One by one,
Photo set and Video set is hidden until the product is finished or cancelled.

What happens with the video:

- **No video file is kept or sent.** Claude reads pictures, not video. While the video runs, the
  camera keeps up to 8 views: the stillest look from each angle. Those views are sent together
  and counted as one arrangement seen from several sides (`web/src/count/videoViews.ts`).
- **The views are not added up.** Claude is told that every view shows the same items, to count
  each part of the arrangement in the view that shows it best (usually from above), and to use
  the other views only to find what that view hides. The wording is `VIEWS_GUIDE` in
  `apps-script/Code.gs`, with an identical copy in the stock server's `src/vision/prompts.ts`.
- **It is counted twice**, like a photo set: once from the views alone when the video ends, and
  again with the detail photos on **Next**. If the two counts differ the rows are marked Low.
- **It is a choice, not the default.** A phone that has never chosen it takes photo sets. The
  choice is remembered on each phone. To make it the default, change the `false` in
  `rememberedChoice(VIDEO_COUNT_KEY, false)` in `web/src/count/CountFlow.tsx`.

Things to know:

- **A view from above matters most.** In a test with rendered scenes of bottles and real Claude
  calls, a tight grid of 12 counted from one front photo gave 4 and 7; from the four views of a
  video it gave 12, five times out of five. Eleven bottles put down any way gave 9 and 6 from one
  front photo, 10 from one raised photo, and 11 from the video five times out of five. Those were
  clean computer pictures: real shelves are harder, so check it against hand counts before
  trusting it.
- **It cannot count what no view shows**, or large quantities. Hundreds of pieces in bags, sacks
  or cartons are still counted as full packs times the pieces in each.
- It needs the in-app camera (https), and a backend that says it takes several views
  (`countViewLimit`). With an older backend the option is not offered.
- The limits that decide which moments are kept were set on simulated footage, not on phones.
  They are together at the top of `web/src/count/videoViews.ts`.
- Each video is two requests to Claude with up to 8 pictures each, so it costs several times what
  a photo set does. A stronger model than the default is one setting, `CLAUDE_MODEL`.

## Deleting a product

On the Products screen, open a product and tap **Delete product**, then confirm. The product is
removed from the Products tab together with what was counted for it: its rows in Claude_Counts
and its hand counts in the adjustments tab. A product added later under the same name starts from
nothing. The row is emptied, not removed, because each Stock row mirrors the Products row at the
same position; the next new product takes it. The product's photo stays in Drive. The app cannot
undo a delete; the Sheet's version history can.

The button appears only when the deployed Apps Script supports it.

## Front and back photos

Photos taken together are a set: the first photo is the
one counted, and up to three more (the front and back of one item, a marking on a sack) are read
for details. The whole set goes to Claude as one request, so one request returns the count and the
details. In the camera, tap **Next** to move to the next product; with Upload, tap **Count this set**.

Sets are on unless someone chooses otherwise, and each phone remembers its own choice. It is chosen
in the camera, where the photos are taken: **One by one**, **Photo set** (shown as **Stock, front,
back** where video is not offered) or **Video set**. With **One by one**, every photo is counted on its own: a close-up of a back
label sent that way comes back as a separate product with one piece.

- Claude counts from the first photo only, and still counts products no close-up shows.
- A new product is created with every detail read from the set.
- For a product already in the Sheet, the details fill only the cells that are empty. Nothing a
  person entered is replaced, the name is never changed, and a Low-confidence row fills nothing.

The option appears only when the deployed Apps Script supports it.

## Where stock is kept

There are four places: Settings B4, B5, B6 and B8 in the Sheet, and the `locations` table on the
stock server, which must name the same ones. The word in the name decides how a place is counted:
"Shop shelf" is counted in single pieces; a name containing bag, sack, box or carton ("Warehouse
bags", "Warehouse sacks", "Warehouse boxes") is counted in full ones, pieces in each, plus loose
pieces.

The fourth place came later. A Sheet from before it gets it by pasting the current `Code.gs`,
deploying a new version and running `setup()` once: that names "Warehouse boxes" in Settings B8,
adds its four columns to the Stock tab before the totals, and rewrites the Stock formulas to count
it. Until then the stock server holds back every change for the Sheet, so none is refused.

## Logo

Save the logo as `web/src/assets/logo.png` (or .jpg, .webp, .svg) and it appears at the top of the
side panel, shown whole and up to 10rem tall. The side panel opens from the menu button at the top right
and also holds **Sign out**.

## Installing the app on a phone

The app can be installed like any other app, with its own icon and no browser bars.

- **Android (Chrome):** open the menu (top right) and tap **Install the app**, or use Chrome's own
  menu > Install app.
- **iPhone (Safari):** tap **Share**, then **Add to Home Screen**. The menu says so on an iPhone.

The installed app keeps its own files on the phone (`web/public/sw.js`), so it opens fast and
opens without a signal. It never keeps the stock server's answers: product lists, stock figures and
saves always come from the server. A new version shows the next time the app is opened online.
The icons are made from `web/src/assets/logo.png`; replace the PNGs in `web/public/` to change them.

## Signing in

The app opens on a sign-in screen where the counter picks their name from a list and types a 4-digit code (`4444` for
now, set as `ACCESS_CODE` in `web/src/SignIn.tsx`). The names, each with its own colour, are the `STAFF` list in the same file: add or remove a
person there and push. A phone signed in under a name that is no longer listed is asked again.
The phone remembers the sign-in; changing the
code and pushing asks every phone for the new one. The name is saved with every count. The code is
part of the app every phone downloads, so it keeps out a passer-by, not a determined person: the app
secret checked by the Apps Script is what protects the Sheet.

## Reviewing counts on the Photo screen

Once photos are counted, the status line reads **Review N images** and the images sit side by side
in a strip to swipe through. Under a gold line, **Check the count before saving** holds the rows the
same way: one row fills the screen with the next showing at its edge, and a swipe moves to it, so a
long count is not a long scroll. Each row has its own **Save**, and with more than one row
**Save all N rows** above them saves the lot.

A row read as a new product that the list already holds (the same barcode, or the same name and
size) says **Already in the list**, with **Use this product** to count it for that product and
**View details** to open the product on the Products screen. A row for a listed product has
**View product details** too. The rows wait while the product is looked at. Adding a product on
the Products screen is flagged the same way, and cannot be saved as a second copy.

Under another gold line, **Saved** lists the last three saves made on this phone, with a **more**
button. That opens a panel from the right, **Saved today**, with everything saved today by anyone,
the newest first: what was done, where, when and by whom. Saves still waiting on the phone for a
signal are listed first, as they are not on the server yet.

## Marking a product unavailable

On the product form, **Availability** is Available or Unavailable, and an unavailable product is
given a reason: **Expired**, **Discontinued** or **Challenged**. It stays in the list with its stock
and its counts, and can still be counted. It is marked "Unavailable" wherever it shows (Products,
Stock taken, Admin, and when picked for a count), and it is no longer flagged for reorder. Making it
Available again puts it back as it was. It is kept in the database only: the Sheet's Products tab
has no column for it.

## The Stock screen

**Stock taken** shows the stocktake as a timeline. A dark card on top says how many products have
been counted, with a bar, and the pieces in all, how many need a second check and how many are at or
below their reorder level. Under it a line runs down the left with a marker for every product: the
one counted most recently first, grouped under Today, Yesterday or the date, with the time beside the
marker and who counted it on the card. Products nobody has counted yet wait at the end on a broken
line. A red marker needs a second check; an amber one is due for reorder. The **Check** and
**Reorder** pills narrow the line to those. Times are by the phone's own clock.

## The Admin screen

People marked `admin: true` in the `STAFF` list (David Mensah for now) get a fifth tab, **Admin**. It
needs the stock server (the Apps Script alone does not offer it) and has four parts:

- **Overview**: what the stock is worth at selling price, pieces in stock, products, how many are
  counted in this stocktake, entries made today, how many of today's Claude photos are used, and how
  many images the shop's own computer vision has read today (hover counts and counts with outlines,
  on the Mac, at no cost). On screen Claude is named **C-111** and the shop's computer vision
  **Pro Vision**.
  Below them, **Who reads photos**: one switch for every phone, between the shop's Mac (free) and
  C-111, with a tick for letting C-111 read when the Mac does not answer. The hover count always
  needs the Mac.
  Then **Notifications**: expired products, products expiring within 30 days, stock at or
  below the reorder level, counts that need a second check, a Google Sheet that has fallen behind or
  refused changes, the photo limit running out, and products not counted or without a price. Tap one
  to go to the products it is about. They are worked out from the data each time, so none goes stale.
- **Expiry**: products already expired, expiring within 30 days, and within 90 days, with the stock
  left of each. An expiry written as a month (`2027-03`) is good to the end of that month.
- **Stock taken**: who has counted, how much and when, and the newest 60 entries (photo counts and
  entries by hand) grouped by day. Each entry is one line: the product, what was done and how many.
  Tap it to unfold who, where, when, the confidence and the note, with a button to the product.
  **Show one day** is a calendar: pick a day and every entry of that day is listed, however far back
  in the stocktake it is. A day with nothing shows an empty box with the words under it.
- **Products**: every product with its stock, price and flags, with search and filters. Products are
  added on the Products screen, with the round **+** button at its bottom right. Tap a product to see its stock in each place, its details and its latest
  entries, then **Edit product** or **Change stock**. These open the same product form and stock
  form as the other screens.

The screen is hidden from the other staff, not locked: everyone holds the same app secret, and the
screen gives no power over products or stock that the other screens do not already give.

## Side-by-side test: SAM 3 against Claude

In the counting tests in `vision-lab/`, SAM 3 (Meta's free model) beat Claude on public photos. This
test checks it on the shop's own stock without changing how anyone counts:

- Claude still reads every count photo, and counters see only Claude's number.
- The server also sends the photo (or the video's views) to SAM 3, running on a Modal GPU
  (`vision-lab/service.py`), in the background. With it go a few words from Claude saying what one
  piece looks like ("white pump bottle"): SAM 3 finds the piece it is surest of from those words
  and counts everything that looks like it.
- Both answers are kept in the `count_readings` table. A saved count points back to its reading.
- **Admin → Overview → Claude vs SAM 3** compares both with the numbers counters saved: how often
  each was exact, how far off it was on average, and, most telling, how often SAM 3 had the number
  a counter changed Claude's answer to. Only photos of one product, counted in loose pieces, are
  compared: SAM 3 counts what it is told to look for, so it cannot tell apart two products of the
  same shape, and it does not read cartons.

Nothing a counter does waits for SAM 3, and a SAM 3 failure never stops a count; failures are shown
on the card. The test is on when the server has `SAM3_URL` and `SAM3_SECRET`, and off without them.
Modal charges for its GPU by the second while SAM 3 is running (it stops after two idle minutes).

## Hover count

The second card on the Photo screen, under the big **Details only** card. Take photos and Upload wait
under it in a dropdown, **Other ways**, which folds away again once one is chosen. (Where no shelf
counter is set up there is no hover count, and those two are shown as cards as before.) It uses no Claude and costs nothing per count: the shop's own
Mac does all of it, so the Mac must be on with the counter running (`uv run shelf-counter --online`).
One product at a time:

1. **Hover.** Tap the red button and move the phone slowly over the product's stock, so every piece
   is seen at some moment. Tap again to stop (it stops by itself after 15 seconds). No video file is
   kept: the camera keeps up to 5 still views from it.
2. **Check the outlines.** A few seconds after the video, **What the video counted** opens over the
   camera: the view the most was found in, with a box on every piece counted. Tap off anything that
   should not count, tap anything missed, and press **Use**. Closing it instead keeps the Mac's own
   number. The count stays on the camera screen, and tapping it opens the outlines again.
3. **Close-ups.** Take 3 to 6 photos of one item: the front, the back, the barcode, then the
   ingredients, the dates and batch number, and any other side with writing. **Finish** is allowed
   after the third, and the set sends itself after the sixth.

On the Mac, a free model (Qwen, run by llama.cpp) says in a few words what one piece looks like
("white pump bottle"), and SAM 3 counts the pieces matching those words in every view. The count is
the most found in any one view: seen from several sides, the view that shows the most hides the
least. A count checked on the phone is High confidence; otherwise views that agree make it High and
views far apart make it Low. The same model then reads the close-ups for the product's details.

- All of the product's stock must be in view at some moment. Stock that never fits in one view (a
  long shelf) is undercounted: do it in sections.
- Closed bags, sacks and cartons are not counted by outlines. The reader's own numbers are kept for
  those, marked for a check.
- If nothing matches the reader's words, its own count from one view is kept, marked Low.

## Details only

The big gold card at the top of the Photo screen, marked with a star: it is the way in use for now.
It is for stock the staff count themselves. There is no
video: take 1 to 6 close-ups of one item, the front first, then the back, the barcode and any other
side with writing, and tap **Finish**. Nothing is sent until Finish is tapped: after the sixth the
shutter stops, so a stray tap cannot start a second product. The same free model on
the Mac reads them for the product and its details, as it does a hover count's close-ups, and counts
nothing. The row comes back with an empty count box marked **Enter the count**, and it cannot be
saved until a number is typed. Like Hover count it uses no Claude, and it is shown only where the
Mac counter is set up.

**Already taken.** When the close-ups turn out to be of a product that is already in the list, the
app stops and asks before the row is kept: it names the product, says what is already saved for it
in this stocktake, and offers **Cancel**, which drops the close-ups, or **Continue**, which keeps
them as a row for that product. Another variant of a listed product is not asked about: a different
barcode, or a different variant where both state one, makes it a product of its own.

## Counting with outlines (the shelf counter)

Beside the **Pieces** box, on a count row and on Adjustments, **Count with outlines** opens a photo
with a box drawn on every item the shop's own Mac found. The counter says what to count in a few
words ("white pump bottle") or drags a box around one item, taps off anything outlined that should
not count, taps anything it missed, sets how many deep the stock goes, and the number is filled into
the Pieces box. Nothing is saved until the row or adjustment is saved as usual. On a count row it
starts from the photo already taken.

The counting is done by `shelf-counter/`, a separate project that runs Meta's free SAM 3 model on the
Mac. Nothing is paid per photo. It works only while the counter is running on the Mac:

```sh
cd shelf-counter && uv run shelf-counter --online
```

A phone on the app's https page cannot call a computer on the shop's Wi-Fi, so the photo goes to the
stock server, which passes it to the Mac through a free Cloudflare tunnel that the command opens. The
tunnel's address is new on every start; the Mac tells the server where it is each time
(`registerShelfCounter`), proving itself with `SHELF_COUNTER_SECRET`, which phones never hold. The
button appears once a counter has registered. With the Mac off, the button says so in plain words.

## Secrets

Every secret is kept in one file, `.env` at the project root (git-ignored). Copy `.env.example`
to create it. Nothing secret is written in the code, `package.json` or this README.

| Variable | Used by | Reaches the browser? |
|---|---|---|
| `CLAUDE_API_KEY` | local backend only | No |
| `VITE_APP_SECRET` | app and local backend | Yes, by design: it is the app's password |
| `VITE_API_URL` | app | Yes (not a secret) |
| `SAM3_URL`, `SAM3_SECRET` | stock server, for the side-by-side test | No |
| `SHELF_COUNTER_SECRET` | stock server and the Mac's `.env`, for counting with outlines | No |

Google Apps Script cannot read a `.env` file. For the deployed backend the same two secrets go
in its Script Properties, which is Google's equivalent.

## Run it locally, without a Sheet

```
cd web
npm install
npm run backend    # terminal 1: local stand-in for the Sheet, on port 8790
npm run dev        # terminal 2: the app, on http://localhost:5173
```

The local backend runs the real `Code.gs` against an in-memory copy of the workbook: saves last
until it stops, the Stock screen does not recalculate, and product photos are not stored.
With `CLAUDE_API_KEY` set, Claude reads photos for real and the key is billed. Without it, every
photo gets the same canned answer.

## Connect the real Sheet

1. Create a new, blank Google Sheet (sheets.new) and give it a name. A Sheet made by uploading
   `stock_count_system.xlsx` also works; `setup` keeps the tabs it finds.
2. In the Sheet: Extensions > Apps Script. Then:
   - Project Settings (gear) > tick "Show appsscript.json manifest file in editor".
   - Back in the Editor, replace `appsscript.json` with `apps-script/appsscript.json`. It limits the
     script to this spreadsheet, Drive files it creates itself, and calls to Claude. Without it the
     script asks for all of Drive, which Google blocks ("This app is blocked").
   - Replace `Code.gs` with `apps-script/Code.gs`, and save.
3. Project Settings > Script Properties, add:
   - `CLAUDE_API_KEY`: the key from the Claude Console.
   - `APP_SECRET`: the value of `VITE_APP_SECRET` in `.env`.
   - `CLAUDE_MODEL` (optional): defaults to `claude-haiku-5-5`. Set `claude-opus-5-5` for more
     careful counting at a higher price per photo.
4. In the editor, choose the `setup` function and press Run. Approve the permissions. In a blank
   Sheet it creates the tabs Settings, Products, Claude_Counts, Form_Adjustments and Stock with
   their formulas, a hidden `App_Requests` tab, and a Drive folder "Stock app product images"
   (anyone with the link can view, so photos can be shown).
5. Deploy > New deployment > Web app. Execute as: Me. Who has access: Anyone. Copy the URL
   ending in `/exec`. Opening it in a browser should show `{"ok":true,...}`.
6. In the project's `.env`, set `VITE_API_URL` to that URL.
7. `npm run dev` to test, `npm run build` to produce `web/dist/`, which can be hosted on any
   static host (Netlify, Cloudflare Pages, GitHub Pages).

After changing `Code.gs`, use Deploy > Manage deployments > Edit > New version, so the URL stays
the same.

## The stock server

The backend with a real database lives in its own repository,
[YottademTech/queenscode-stock-api](https://github.com/YottademTech/queenscode-stock-api). Check it
out as `server/` inside this one (the folder is ignored here); its tests use the Apps Script and the
app's contract from this repository. Its README covers running it, deploying it on Vercel, and
moving the shop onto it.

The Apps Script has two secrets in its Script Properties: `APP_SECRET`, which the app sends, and
`SERVER_SECRET`, which only the stock server holds and which alone opens the actions it uses
(copying changes into the Sheet, storing and trashing photos, reading the whole Sheet out). Until
`SERVER_SECRET` is set those actions are switched off.

## Things to know

- **The secret is inside the built app.** Anyone who has the app can read it. Share the link only
  with staff, change `APP_SECRET` (and rebuild) when someone leaves, and set a monthly spend limit
  on the API key in the Claude Console. The backend also stops at 1,500 photos per day.
- **Sheet limits.** The Stock formulas cover 200 products and 500 photo-count rows in total.
  The app refuses a save that would not fit. Clear old Claude_Counts rows between stocktakes.
- **Stocktake date.** Counts are filed under Settings!B3. Change it in the Sheet to start a new
  stocktake. The app does not show the date, so check it in the Sheet before a new stocktake.
- **Check, then save.** Each photo is counted in the background while you take the next one. Every
  row Claude returns waits on the Photo screen until you check it and tap Save, so nothing reaches
  the Sheet unseen. Low-confidence rows are flagged CHECK on the Stock screen once saved.
- **In-app camera.** "Take photos" opens a camera that stays open between shots. Browsers only
  allow it on https (or localhost); elsewhere the card opens the phone's own camera instead.
- **Counting twice adds up.** Two saved photo counts of the same product and place are summed.
  The review screen warns before this happens. Use "Hand count > Correct the count" to replace a
  number.
- **Several people at once.** Saves from different phones are written one after the other, and a
  save sent twice is written once. When two people have the same product open, the first to save
  wins: the second is told someone else changed it, and opens the product again to see the change
  before making theirs. A phone sees other people's changes after its own next save or a reload.
- **No signal.** Confirmed counts are kept on the phone and sent when the connection returns.
  Reading a photo and saving a product need a connection.

## Tests

```
cd web
npm run test:backend   # runs the real Code.gs against an in-memory sheet
npm test               # app logic
npm run build          # type check and production build
```

