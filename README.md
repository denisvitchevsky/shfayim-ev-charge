# Shfayim EV charge

Start a charge at the Shfayim parking lot by telling Siri the station number and the cable, instead of scanning two QR codes and typing your details every time.

> "Hey Siri, charge the car." "Which station?" "5121." "Cable A or B?" "Cable A."

Safari opens on the card page with the station, car and phone number already filled in. You pay by card, then press Start, or have it pressed for you.

This is unofficial and not connected to the parking operator. It uses their normal website, so it can stop working when they change it. If that happens, scan the QR codes as usual.

## Set up your iPhone

You need Safari as the default browser, because the shortcut opens a web page.

1. Install [Userscripts](https://apps.apple.com/app/userscripts/id1463298887) from the App Store and open it once.
2. Turn Userscripts on and [allow it on the charging site only](#allow-userscripts-on-the-charging-site-only).
3. In Safari, open [the script](https://raw.githubusercontent.com/denisvitchevsky/shfayim-ev-charge/main/shfayim-ev-charge.user.js). Tap the page menu button by the address bar, choose Userscripts, and tap the install prompt. If Safari asks about access to `raw.githubusercontent.com`, choose **Allow for One Day**, which is enough to install.
   To check it, open [`evcapp.20fl.co.il/#evc=settings`](https://evcapp.20fl.co.il/#evc=settings). If you see "EV charge settings", the script is running. If you see the site's camera screen, it isn't installed or isn't allowed on the site.
4. In Safari, open [the shortcut](https://github.com/denisvitchevsky/shfayim-ev-charge/raw/main/Charge%20the%20car.shortcut), open the downloaded file and add it. If that doesn't work, [make it by hand](#make-the-shortcut-by-hand).

### Allow Userscripts on the charging site only

Userscripts suggests allowing it on all websites. You don't need that here, and it's safer not to.

1. Open Settings → Apps → Safari → Extensions → Userscripts and turn on **Allow Extension**. Before iOS 18, Safari is directly in Settings, not under Apps.
2. On the same screen, under Permissions, set **Other Websites** to **Ask**.
3. In Safari, open [evcapp.20fl.co.il](https://evcapp.20fl.co.il/). It may ask for the camera, which you can decline for now.
4. Tap the page menu button by the address bar, then Userscripts, and choose **Always Allow**. If Safari then asks where, choose this website only, not every website.

To check it, go back to the screen in step 1. `evcapp.20fl.co.il` should be listed under Permissions as **Allow**, and Other Websites should still say **Ask**. You can change or remove access there at any time.

The wording can differ a little between iOS versions.

## Charge

1. Plug the cable into the car first. The site rejects a cable that isn't connected.
2. Say "Hey Siri, charge the car", then the station number and the cable.
3. The first time, type your car and phone number into the site's form. They're saved on your phone and filled in from then on.
4. Check that the station in the bar at the top is the one in front of you, then pay by card.
5. Press Start. After your first charge you can choose **Press Start for me next time**.

To change your details or that choice, open [`evcapp.20fl.co.il/#evc=settings`](https://evcapp.20fl.co.il/#evc=settings).

If something goes wrong, the script stops and leaves you on the site's own page. It never retries a payment, and never presses Start twice.

## Add a station

If a station isn't in [`stations.json`](stations.json), the site's camera opens. Scan the QR under your cable letter, and your phone remembers that cable.

To add it for everyone, tap **Share this station** at the end, which opens a filled-in GitHub issue. A photo that shows the station number and both lower QR codes works too. On a Mac, `swift tools/read-photos.swift photo.heic` prints the number and the codes.

For the repo owner: add the `approved` label to the issue. The station is then checked, added to the list, and picked up by every phone the next time it opens the site.

## Customize

- **Your own copy:** fork the repo and change `REPO` at the top of the script, and the links in this file. Add an `approved` label to your fork.
- **Another lot run by the same operator:** change `LOT` in the script, and the `32` in `scripts/add-station.mjs`. It's the first number in the lower QR codes. This hasn't been tried.
- **Siri phrase:** rename the shortcut. Its name is what you say.
- **Updates:** the station list updates itself. The script doesn't, because it runs on a page where you pay. To update it, repeat step 3.

### Make the shortcut by hand

1. **Ask for Input**: type Number, prompt "Which station?".
2. **Choose from Menu**: prompt "Cable A or B?", with the items "Cable A" and "Cable B".
3. Under Cable A, **Open URLs**: `https://evcapp.20fl.co.il/#evc=[Provided Input]-A`
4. Under Cable B, **Open URLs**: `https://evcapp.20fl.co.il/#evc=[Provided Input]-B`
5. Name it "Charge the car".

## How it works

The upper QR on every station opens the same page. Each lower QR holds a code such as `32-2333-1-wGQShdWG`: the lot, the charger, the cable and a random part. The code can't be worked out from the station number, which is why there's a list.

The site only takes a code through its QR scanner, so the script gives the scanner a drawing of the right QR instead of a camera picture. The site then does its usual check with the station. The script fills in the details form and goes no further than the card page until your card is approved. It doesn't run inside the payment form and never sees your card.

Your car number, phone number and settings stay on your phone.

## Tests

```sh
npm install
npx playwright-core install webkit
npm test
```

The tests load the site's public files and simulate every charging and payment call. Set `BROWSER=chromium` to use Chromium instead.
