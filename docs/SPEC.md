# Specification

## Purpose

Show which words in a PDF are hidden but can still be read, cut words out so that they are gone, and check the result before it is handed over.

## Input

A PDF that the browser can read, also one that is locked with a password if the password is given. The file is opened in the page and is not sent anywhere.

## What is shown

**Hidden words on the pages.** A word is listed when its letters are in the file but cannot be seen on the drawn page. Each has a reason:

| Reason | Marked at the start |
| --- | --- |
| Under a bar | Yes |
| Under a note or comment | Yes |
| Behind a scan, where the scan shows a bar | Yes |
| In the colour of what is behind it | No |
| Set not to be shown | No |
| Outside of the page | No |

The first three are places where somebody meant to hide a word. The others can be harmless, so a person decides.

**Parts that are not on the pages.** The author and title, notes, form fields, attached files, hidden layers, bookmarks, scripts and older versions of the file, each with a line saying whether the copy will have it.

## What can be marked

- A hidden find, from the list.
- Words on the page, by pressing one or dragging across several.
- A name or number, everywhere in the file. Capitals and the way a word is broken across lines do not matter.
- An area, for signatures, photos and scans.

All of it works with the keyboard too.

## Rules for the copy

1. Letters under a mark are taken out of the drawing commands of the page. Lines and pictures under a mark lose that part.
2. All bars are equally wide, and the rest of the line moves up to them. The width of a gap can be enough to tell which name was there. This can be switched off.
3. A page that cannot be followed in every command becomes a picture, with the marks painted into it. The report says which and why.
4. Titles, author data, older versions, attached files and scripts are always taken out. Notes and form fields go if they are under a mark, if they repeat a cut word, or if the person asks for it.
5. Cut words are also taken out of bookmarks, layer names, jump marks and the text for screen readers.
6. The original is not changed.

## Rules for the report

1. The finished copy is opened again by another PDF reader (pdf.js) than the one that made the cuts. If it finds text under a bar, the copy cannot be saved.
2. If a cut word turns up outside of the pages, or an older version is inside, the copy cannot be saved either.
3. Hidden words that are still in the copy come first in the report. So do cut names that can be read elsewhere in it.
4. Words of fewer than four letters are not looked for outside of the pages, because they turn up there by chance. The report names them.
5. Pages without text are named, because nothing on them can be found or checked.
6. The page never says that a file is safe. It says what was looked for and what was found.

## Not part of it

Reading writing in scans, finding names by itself, and changing anything but marked places.
