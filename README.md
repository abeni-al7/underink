# Underink

Underink shows which words can still be read under the black bars of a PDF. It cuts them out, and opens the copy again to check that they are gone.

Live: https://underink.vercel.app

![Underink demo](docs/media/underink-demo.gif)

## The problem

A black bar drawn over a name in a PDF hides nothing. The name is still in the file, and anyone can copy it out. Courts, ministries and companies keep publishing files like that. Even when the name is really removed, the gap is as wide as the name was, and that can be enough to tell who it was.

## What it does

- Holds a PDF to the light: words under bars, under notes, behind scans, and white on white become readable on the page.
- Lists what else the file carries, such as notes, older versions and attached files.
- Cuts marked words out of the file. The pages stay sharp and can still be searched.
- Makes all bars the same width and closes the line behind them, so the gap says nothing about the name.
- Opens the copy with a second PDF reader. If that finds text under a bar, the copy cannot be saved.
- Says what is still in the copy and what could not be checked.

The file is not uploaded. The example is an invented letter with the mistakes that are made most often.

## How it works

A PDF page is a list of drawing commands. Underink follows them, finds the commands that made a marked word, takes out only those letters, and copies the rest as it was. A page with commands it does not know becomes a picture, so that nothing is guessed. [The architecture notes](docs/ARCHITECTURE.md) explain it.

## Run it

Node 22.18 or newer.

```
npm install
npm run dev
npm test
```

With the site running, `npm run check -w web` goes through the whole work in a real browser and reads the saved copy.

## Limits

Line breaks and the width of table columns were decided when the old words were there, and they stay. In fonts that are not TrueType, the shapes of letters that only the cut words had stay too, and the report lists them. Writing in a scan is not read, so names there have to be marked by hand. Read a copy yourself before you send it. No program knows which of the words around a bar say who is meant.

## Documentation

- [Specification](docs/SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- Decisions: [cut the commands](docs/adr/0001-cut-the-commands.md), [equal bars](docs/adr/0002-equal-bars.md), [judge by the drawn page](docs/adr/0003-judge-by-the-drawn-page.md), [a second reader](docs/adr/0004-a-second-reader.md), [nothing is sent](docs/adr/0005-nothing-is-sent.md)
