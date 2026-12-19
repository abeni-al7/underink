---
name: Underink
description: Shows what a PDF still says under its black bars, and covers it with the tint of a bank envelope
colors:
  ink: "#17406b"
  ink-deep: "#0f2d4d"
  ink-soft: "#d3dfea"
  ink-off: "#5d7590"
  label: "#b93a10"
  label-soft: "#fdeee7"
  desk: "#dfe7ee"
  desk-hover: "#cfdbe6"
  desk-line: "#b4c4d3"
  paper: "#ffffff"
  text: "#10202e"
  text-2: "#46596b"
typography:
  wordmark:
    fontFamily: "'Radio Canada Variable', 'Radio Canada', 'Segoe UI', sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.01em"
  headline:
    fontFamily: "'Radio Canada Variable', 'Radio Canada', 'Segoe UI', sans-serif"
    fontSize: "1.1875rem"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.005em"
  action:
    fontFamily: "'Radio Canada Variable', 'Radio Canada', 'Segoe UI', sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 650
    lineHeight: 1.5
  body:
    fontFamily: "'Radio Canada Variable', 'Radio Canada', 'Segoe UI', sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
  control:
    fontFamily: "'Radio Canada Variable', 'Radio Canada', 'Segoe UI', sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 600
    lineHeight: 1.5
  small:
    fontFamily: "'Radio Canada Variable', 'Radio Canada', 'Segoe UI', sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.5
rounded:
  r: "2px"
spacing:
  tight: "8px"
  inner: "12px"
  edge: "16px"
  panel: "20px"
  desk: "24px"
  control: "44px"
components:
  button-open:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.r}"
    padding: "0 16px"
    height: "{spacing.control}"
  button-open-hover:
    backgroundColor: "{colors.ink-soft}"
  button-ghost:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.control}"
    rounded: "{rounded.r}"
    padding: "0 16px"
    height: "{spacing.control}"
  button-ghost-hover:
    backgroundColor: "{colors.ink-deep}"
  button-primary:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    typography: "{typography.action}"
    rounded: "{rounded.r}"
    height: "52px"
  button-primary-hover:
    backgroundColor: "{colors.ink-deep}"
  button-primary-disabled:
    backgroundColor: "{colors.ink-off}"
  button-second:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
    typography: "{typography.action}"
    rounded: "{rounded.r}"
    height: "52px"
  button-second-hover:
    backgroundColor: "{colors.ink-soft}"
  button-quiet:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    height: "32px"
  mark-toggle:
    backgroundColor: "transparent"
    textColor: "{colors.ink}"
    typography: "{typography.control}"
    rounded: "{rounded.r}"
    width: "84px"
    height: "40px"
  mark-toggle-hover:
    backgroundColor: "{colors.ink-soft}"
  mark-toggle-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  tool-button:
    backgroundColor: "transparent"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "40px"
  tool-button-hover:
    backgroundColor: "{colors.desk-hover}"
  tool-button-on:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
  segment:
    backgroundColor: "#cad7e3"
    textColor: "{colors.text}"
    rounded: "{rounded.r}"
    padding: "2px"
  segment-on:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.ink}"
  field:
    backgroundColor: "{colors.paper}"
    textColor: "{colors.text}"
    rounded: "{rounded.r}"
    padding: "0 12px"
    height: "{spacing.control}"
  page-button-hover:
    backgroundColor: "{colors.desk-hover}"
  page-button-current:
    backgroundColor: "{colors.ink}"
    textColor: "{colors.paper}"
    rounded: "{rounded.r}"
  count:
    backgroundColor: "{colors.label}"
    textColor: "{colors.paper}"
    rounded: "{rounded.r}"
    padding: "0 5px"
    height: "22px"
  message-band:
    backgroundColor: "{colors.ink-deep}"
    textColor: "{colors.paper}"
    padding: "6px 8px 6px 16px"
  panel-foot:
    backgroundColor: "#f3f7fa"
    textColor: "{colors.text}"
    padding: "{spacing.panel}"
---

# Design System: Underink

## Overview

**Creative North Star: "The Inside of the Envelope"**

Banks print a dense pattern on the inside of their envelopes so that nobody can read the letter by holding it to the light. A black bar drawn on a PDF is an envelope without that pattern. Underink holds the page to the light, shows the words that come through, and puts the pattern over what has to go.

The interface is made of three flat materials. The header is envelope blue, printed with the pattern. The desk under the page is the pale inside of the envelope. The page and the panel are white paper. An orange red, taken from the label on a registered letter, warns about what can still be read.

It is a work tool for people who are not PDF experts. The page has the middle of the screen, the list of hidden words stands beside it, and the button for the next step stays at the foot of the panel. Rows are compact and separated by thin lines. Everything is said in words, and colour and pattern support them.

**Key Characteristics:**
- One blue for the header, the controls in use and the marks.
- A real line pattern, used only for the envelope and for what is marked.
- One warm colour, kept for warnings about what can be read.
- One type family with even figures.
- Corners of 2 px, thin lines, and one shadow, under the page.

## Colors

Cool blues and white, with one orange red set against them. The named values are custom properties in `web/src/styles/tokens.css`, except `ink-off` and `desk-hover`, which are written as literal values in `web/src/styles/app.css`.

### Primary
- **Envelope Ink** (`ink`): the header, the main button, the current page, the light switch when it is on, the pattern and the frame of a mark. On pale or white ground it is also the text colour of a control.
- **Deep Ink** (`ink-deep`): hover on an ink button, the message band under the header, the caret and the focus ring.
- **Thin Ink** (`ink-soft`): hover on a white button, and the lines between rows in the panel.
- **Faded Ink** (`ink-off`): the fill of a filled button that cannot be used now. White text on it has a contrast of 4.76 to 1.

### Secondary
- **Registered Label** (`label`): a hidden word that is not marked yet, the words shown through the bars, the count on a page, text found elsewhere in the file, and lines that ask for attention in the panel and the report.
- **Label Paper** (`label-soft`): the ground under a hidden word on the page before it is marked.

### Neutral
- **Pale Envelope** (`desk`): the desk, the column of pages and the toolbar.
- **Pressed Envelope** (`desk-hover`): hover on a tool or a page that lies on the desk.
- **Fold Line** (`desk-line`): the lines between the columns, under the toolbar, round a small page, and the scrollbar.
- **Paper** (`paper`): pages, panel, fields and white buttons.
- **Letter Ink** (`text`): all ordinary text.
- **Second Ink** (`text-2`): small explanations on white, and the sign that takes a mark off.

### Named Rules
**The Registered Label Rule.** Orange red warns about what can be read or could not be checked. It is never the colour of a button, a selection or an ornament. A file that cannot be opened is reported in white on deep ink, because it is another kind of problem.

**The Marked Turns Blue Rule.** When a hidden word is marked, its row in the panel changes from orange to ordinary text and its button takes the pattern. On the page the frame changes from orange to blue. The word itself stays orange as long as the page is held to the light.

## Typography

**Body Font:** Radio Canada, variable (with Segoe UI and sans-serif), served with the app

**Character:** Radio Canada was drawn for public notices and reads clearly at small sizes. One family does all the work, and weight and size make the order. Figures have an even width everywhere.

### Hierarchy
- **Wordmark** (700, 1.375rem, 1.2): the name of the app in the header, and nothing else.
- **Headline** (650, 1.1875rem, 1.25): the heading of each part of the panel, and of the report.
- **Action** (650, 1.0625rem, 1.5): the buttons at the foot of the panel.
- **Body** (400, 0.9375rem, 1.5): running text, the file name and the lines of the report. Longer prose stops at 62ch.
- **Control** (600, 0.9375rem, 1.5): buttons, tools, and the word in a row of the panel.
- **Small** (400, 0.8125rem, 1.5): where a word was found, what an option does, and what the search found. Counts and page numbers have this size in 700 and 600.

### Named Rules
**The One Family Rule.** There is no second typeface. The words shown through the bars are set in Radio Canada too, at the height and width of the hidden text, so they are not mistaken for the type of the document.

**The Sentence Rule.** Headings, labels and buttons are written as ordinary sentences or plain verbs, in sentence case.

## Layout

On a wide screen the app fills the window and only its parts scroll. The header lies across the top, with the message band under it when there is something to say. Below are three columns: the pages (108px), the desk, and the panel (400px). A file of one page has no column of pages. Before a file is open there is only the desk, with one short text in its middle.

The page is as wide as the desk allows, up to 760px, with 24px of desk round it. It can be enlarged in three steps, to 1.35, 1.8 and 2.5 times that width. The toolbar lies on the desk above the page. The panel has a list that scrolls and a foot that does not.

There are no custom properties for spacing. The distances that come back are 8px between small things, 12px within a row, 16px at the edges of the header and toolbar, 20px inside the panel and 24px round the page. Parts of the panel are 30px apart.

- **Up to 1180px:** the pages take 88px and the panel 340px, and the toolbar is tighter.
- **Up to 860px:** one column that scrolls as a whole, in the order header, pages, toolbar, page, panel. The pages become a row that scrolls sideways. The toolbar stays at the top and the foot of the panel at the bottom. The controls for size are not shown. Tools, mark buttons and quiet buttons grow to 44px high.
- **Up to 480px:** the light switch shows only its sign, and the signs for Words and Box go.
- **Up to 359px:** the tools may be 36px wide, so that the row still fits.

## Elevation & Depth

The app is flat. Depth comes from the material: white paper on a pale desk, with a thin line where two areas meet. Only the page casts a shadow, because it is the only thing that lies on something. The toolbar and the foot of the panel stay in place while the rest scrolls under them, and have a line and a solid ground, not a shadow.

### Shadow Vocabulary
- **Page on the desk** (`box-shadow: 0 6px 18px -6px rgb(15 45 77 / 0.35)`): under the page in the middle, and nowhere else.

### Named Rules
**The One Shadow Rule.** Only the large page has a shadow. Panels, buttons, rows, small pages and message bands have none.

## Shapes

Corners are cut like paper, with a radius of 2px on buttons, counts, fields and the trough of a switch. Columns, bands, the page and the marks on it are square. Lines between areas and rows are 1px. Outlined controls, marks and found words have a line of 1.5px, which grows to 3px on the mark or word in hand.

The pattern is the form that belongs to this app. Two sets of waves run through each other, in phase and against it, and make a chain of small eyes. One tile measures 48 by 48 and repeats without a seam. White lines at 13 percent on ink make the envelope: 34px for a tile in the header, 30px on a marked button, and 48px on the sheet that covers the window while a file is dragged in. Ink lines at 0.6 of the tile make the mark on the page. Both versions use the same path, in `web/public/tint-dark.svg` and `web/src/lib/tint.ts`.

### Named Rules
**The Tint Means Covered Rule.** The pattern appears on the envelope (the header and the drop sheet) and on what is marked (the mark on the page and its button). It is not a texture for panels, empty areas or the main button.

## Components

Colour changes on the main, open, example and tool buttons take 0.15s. With reduced motion they are immediate. Keyboard focus is a ring of 2px in deep ink, 2px away from the control, and white on the header and message band. The page itself has a ring of 3px.

### Buttons
Plain and solid, with words that say what will happen.
- **Shape:** 2px corners. 52px high at the foot of the panel and 44px in the header.
- **Primary:** ink with white text, the full width of the foot. It turns deep ink on hover and faded ink when it cannot be used.
- **Second:** white with an ink line of 1.5px, for saving a copy that still has readable words in it. On hover it takes thin ink.
- **Open:** white on the printed header, with a sign and the words.
- **Example:** solid ink on the header, so that the pattern stops behind the text. It is there only when the reader has opened a file.
- **Quiet:** underlined ink text. The underline is 1px, and 2px on hover. It is for a step back or a shortcut.

### Tools and Switches
- **Tools:** no ground until hover. Those with only a sign have a spoken name. When one cannot be used the sign is grey.
- **Two-way switch:** for Words or Box, and for Before or Copy. The chosen side is white with ink text in a trough of pale blue (`#cad7e3`).
- **Hold to the light:** a switch of its own. It is solid ink when on and has no ground when off.

### Inputs / Fields
- **Search:** a white field, 44px high, with a line of 1.5px (`#6d8196`), joined to an ink button. The label stands above it. The answer appears below it in small text.
- **Password:** a white field without a line, in the deep ink band.
- **Options:** native checkboxes of 20px in ink, with a sentence and a small explanation. The whole label can be pressed.

### Navigation
- **Pages:** each page is a small picture, 62px wide (44px on a narrow screen), with its number below. The current one lies on ink with a white number. A count in label orange on the upper right corner says how many hidden words are not marked yet.

### Rows of the Panel
- **Hidden word:** the word in 600, cut short with dots when it is too long, and below it the page and the reason in small text. A press on the text goes to the place. The button at the right marks it.
- **Mark button:** outlined in ink with the word Mark. When it is on it has the pattern and the word Marked.
- **Own mark:** the same row, with a cross of 44px that takes the mark off.
- **Other places:** what it is in 600, the text that was found in orange, and what will happen to it in small text.
- **Report line:** a sign of 18px and a sentence, with lists or explanations below. A tick is ink and a warning is orange. Each sign has a spoken name.

### Message Band
Deep ink with white text, right under the header. It carries faults with the file and asks for a password. A cross of 44px closes it.

### The Mark
This is the signature of the app. A mark covers the words with a ground, the pattern and an ink frame.
- **Not marked, held to the light:** the words in label orange with a white edge, on label paper with an orange line.
- **Marked, held to the light:** the ground is white and the pattern is at 30 percent, so the orange words are still seen through it.
- **Marked, lying on the desk:** the pattern is at full strength on a middle blue (`#8fabc5`), and the words are covered.
- **Cut:** a solid black bar, which is part of the new file and is not drawn by the interface.
- **In hand:** the line grows from 1.5px to 3px. The same happens to a mark under the pointer.

When the light comes on, the words appear over 0.9s from a slight blur, with `cubic-bezier(0.16, 1, 0.3, 1)`. With reduced motion they are there at once.

## Do's and Don'ts

### Do:
- **Do** keep orange red (`label`) for what can still be read or could not be checked.
- **Do** cover what is marked with the pattern from `web/src/lib/tint.ts`, and keep it tied to that meaning.
- **Do** say every state in words or with a spoken name as well as with colour.
- **Do** keep the button for the next step in the foot of the panel, with nothing else on its line.
- **Do** use the 2px corner (`--r`) on every control and leave paper and bands square.
- **Do** give controls a height of 44px on screens up to 860px wide, and on any screen that is used with a finger.
- **Do** show changes at once when the reader has asked for less motion.

### Don't:
- **Don't** use a shield, a padlock or a green badge, and don't write that a file is safe. Say what was looked for and what was found.
- **Don't** give a second surface a shadow. The page has the only one.
- **Don't** use the pattern as decoration on panels or on the main button.
- **Don't** add a second typeface or a second warm colour.
- **Don't** set the marks or the words on the page in black. Solid black is for what has been cut.
