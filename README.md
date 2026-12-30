# Shfayim EV charge

Start charging your car at the Shfayim parking lot by talking to Siri. No QR codes to scan, and no car or phone number to type each time.

> **You:** Hey Siri, charge the car.<br>
> **Siri:** Which station?<br>
> **You:** 5121.<br>
> **Siri:** Cable A or B?<br>
> **You:** Cable A.

Safari then opens the parking operator's website and goes straight to the card page. You enter your card and press Start.

This is an unofficial helper for the operator's normal website, [evcapp.20fl.co.il](https://evcapp.20fl.co.il/). If the site changes, it may stop working. You can always scan the QR codes as usual.

**On this page:** [Set up](#set-up-your-iphone) · [Charge](#charge-your-car) · [Fix a problem](#if-something-goes-wrong) · [Add a station](#add-a-station) · [Privacy and payment](#privacy-and-payment) · [Technical details](#technical-details)

## Set up your iPhone

You do this once. You need iOS 15.1 or later, with Safari as your default browser.

There are three parts to install: **Userscripts**, a free app that lets Safari run small scripts; **the script**, which fills in the charging site for you; and **the shortcut**, which lets you start it with Siri.

### 1. Install Userscripts and turn it on

1. Install [Userscripts](https://apps.apple.com/app/userscripts/id1463298887) from the App Store and open it once.
2. Go to Settings → Apps → Safari → Extensions → Userscripts. Before iOS 18, Safari is directly in Settings.
3. Turn on **Allow Extension**.
4. Under Permissions, set **Other Websites** to **Ask**. This keeps Userscripts off every site you haven't allowed.

### 2. Install the script

1. Open [the script](https://raw.githubusercontent.com/denisvitchevsky/shfayim-ev-charge/main/shfayim-ev-charge.user.js) in Safari. You'll see a page of code.
2. Tap the page menu button next to the web address, then tap **Userscripts**.
3. If Safari asks about access to `raw.githubusercontent.com`, choose **Allow for One Day**. It's only needed for installing.
4. Tap the install prompt in the Userscripts window and confirm.

### 3. Allow it on the charging site

1. Open [evcapp.20fl.co.il](https://evcapp.20fl.co.il/) in Safari. If it asks for the camera, you can decline.
2. Tap the page menu button, then **Userscripts**, then **Always Allow**. If Safari asks where, choose this website only.

**Check that it works:** open [the script's settings](https://evcapp.20fl.co.il/#evc=settings). You should see a page titled "EV charge settings". You can enter your car and phone number there now, or wait until your first charge.

If you see the site's camera screen instead, the script isn't running. Go back over steps 1 to 3 before you continue.

### 4. Add the shortcut

1. Open [the shortcut](https://github.com/denisvitchevsky/shfayim-ev-charge/raw/main/Charge%20the%20car.shortcut) in Safari and download it.
2. Open the downloaded file and add it to Shortcuts. If that doesn't work, [make it by hand](#make-the-shortcut-by-hand).

The first time you use it, your iPhone asks whether the shortcut may open the website. Allow it.

Button names can differ a little between iOS versions.

## Charge your car

1. **Plug in first.** The site rejects a cable that isn't connected to a car.
2. **Tell Siri.** Say "Hey Siri, charge the car", then give the station number and the cable.
3. **Fill in your details, the first time only.** If you haven't saved your car and phone number yet, type them into the site's form. After that they're filled in for you.
4. **Check the station.** A bar at the top of the page shows the station and cable, such as "5121 · A". Make sure they match the ones in front of you.
5. **Pay.** Enter your card. Safari can fill it in if you've saved it on your iPhone.
6. **Press Start.** At the end, you can tap **Press Start for me next time** to skip this step from then on.

To change your car number, phone number or the Start choice, open [the script's settings](https://evcapp.20fl.co.il/#evc=settings).

## If something goes wrong

| What you see | What to do |
|---|---|
| The site's camera screen, with no bar at the top | The script isn't running. Repeat [steps 1 to 3](#1-install-userscripts-and-turn-it-on) of the setup. |
| "Scan the QR under your cable letter." | This station isn't in the list yet. Scan the code once, and your phone remembers that cable. |
| "The site didn't accept this cable." | Check that the cable is plugged into the car, then tap **Try again**. |
| The wrong station or cable in the bar | Don't pay. Start again with Siri. |
| "The site is on a different station. Don't pay yet." | The site isn't on the station shown in the bar. Tap **Try again** to start over. |
| "This is taking longer than it should." | Tap **Try again**, or **Scan with camera**. |
| "The card wasn't approved." | Nothing was retried. Continue on the site's own page. |
| A different browser opens | Make Safari your default browser in Settings. |

If the script can't continue, it stops and leaves you on the site's own page, where you can finish by hand.

## Add a station

[`stations.json`](stations.json) lists the stations that work right away. Your phone downloads the latest list each time you open the charging site.

If your station isn't listed, use Siri as usual. The site's camera opens, and you scan the QR code under your cable letter. Your phone remembers that cable from then on.

To add it for everyone, do one of these:

- **From your phone:** after charging, tap **Share this station**. It opens a filled-in GitHub issue for you to submit, so you need a GitHub account. Submit it as it is, because added text gets it refused.
- **With a photo:** send the repo owner a photo that shows the station number and both lower QR codes.

## Privacy and payment

- Your car number, phone number and settings are saved only on your phone. The script gives them only to the charging site, in the form you'd otherwise fill in yourself.
- The script doesn't run inside the payment form and never sees your card.
- It never retries a payment, and never presses Start more than once per charge. It presses Start for you only if you turned that on, and only when the site shows the same station and cable that it checked.

## Update the script

New stations arrive by themselves. The script doesn't update itself, because it runs on a site where you pay. To get a new version, repeat [step 2](#2-install-the-script) of the setup.

---

## Technical details

You don't need anything below to charge your car.

### How it works

The upper QR code is the same on every station and only opens the site. Each lower QR code holds a cable code such as `32-2333-1-wGQShdWG`: the parking lot, the charger, the cable and a random part. That code can't be worked out from the number printed on the station, so the script looks it up in `stations.json`.

The site accepts a cable code only through its QR scanner. The script draws the right QR code and gives it to the scanner in place of the camera picture. The site then checks the cable with the station, as it does after a normal scan.

### Make the shortcut by hand

In the Shortcuts app, create a shortcut named "Charge the car" with these actions:

1. **Ask for Input**, with type Number and the prompt "Which station?".
2. **Choose from Menu**, with the prompt "Cable A or B?" and the items "Cable A" and "Cable B".
3. Under Cable A, **Open URLs**: `https://evcapp.20fl.co.il/#evc=[Provided Input]-A`
4. Under Cable B, **Open URLs**: `https://evcapp.20fl.co.il/#evc=[Provided Input]-B`

`[Provided Input]` is the variable from the first action, so insert it from the variables above the keyboard instead of typing it.

### Customize

- **Siri phrase:** rename the shortcut. Its name is what you say.
- **Your own copy:** fork the repo, then change `REPO` at the top of the script and the links in this file. Add a label named `approved` to your fork.
- **Another parking lot with the same operator:** change `LOT` in the script and the `32` in `scripts/add-station.mjs` to the first number in that lot's lower QR codes. Nobody has tried this yet.

### Approve a new station

This is for the repo owner. Add the `approved` label to the station's issue. A GitHub Action checks the codes, adds them to `stations.json`, and closes the issue with a list of what it added.

The issue must contain only the text that **Share this station** fills in. The action refuses anything else, and refuses to replace a code that's already listed. If a sticker on a station changes, edit `stations.json` by hand.

If you were sent a photo, run `swift tools/read-photos.swift photo.heic` on a Mac to print the station number and the cable codes.

### Run the tests

```sh
npm install
npx playwright-core install webkit
npm test
```

The tests run the script on the site's public files and simulate every charging and payment call. To use Chromium, install it the same way and set `BROWSER=chromium`.
