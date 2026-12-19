# Architecture

Underink is a static page. `core/` reads and cuts PDFs and knows nothing about the page. `web/` is the interface, in React. The core runs in a web worker, so a long file does not freeze the page. pdf.js draws the pages and is the second reader.

## Reading a page

A PDF page is a list of drawing commands. `tokens.ts` splits it into commands and remembers where each begins and ends, so that everything that is not cut can be copied byte for byte. `walk.ts` follows the commands the way a printer would: position, font, colour, clipping, drawings inside of drawings. The result is a list of every letter, shape and picture with its place on the page and the command that made it.

`fonts.ts` finds out which letter a code stands for and how wide it is. `words.ts` puts letters together into lines and words.

## Finding hidden words

`find.ts` compares two things: the letters the file says are there, and the page as it is drawn. A letter whose place shows one even shade is not visible. Then the commands are asked why: something was painted over it, it has the colour of its ground, it is set not to be shown, or a scan lies on top.

Using the drawn page as the judge avoids a long list of special cases. A bar that is hatched, half transparent, made of a thick line or part of a picture looks the same to it.

## Cutting

For each page with marks, `cut.ts` goes through the commands that made something under a mark:

- **Text.** The codes of the letters are taken out of the command. With equal bars, the line is set again: every bar gets the same width and every gap the same space, and what follows on the line moves up.
- **Lines and areas** are clipped, so the part under the mark is not painted, and small shapes wholly under it are dropped.
- **Pictures** are unpacked, the marked pixels are painted black, and they are packed again (`pixels.ts`).
- **Drawings used more than once** are copied first, so a cut on one page does not change another.

Then new bars are drawn.

Fonts come after that (`glyf.ts`, `file.ts`). A font in a PDF often holds only the letters that occur. If "q" was only in the cut name, its shape in the font would give it away. Letters that nothing uses any more are emptied in TrueType fonts, and their widths and names are removed.

## Cleaning the file

`file.ts` takes out what a copy should not carry, removes cut words from the texts that remain, and finally keeps only the objects that can be reached from the pages. The file is written new. Nothing is appended to the old one, so no older version stays inside.

## Checking

The worker opens the finished bytes again with the core and looks for cut words, older versions and hidden words. The page opens them with pdf.js and asks for the text under each bar. The two readers share no code for reading text. Only when both come back with nothing is the copy offered.

## Risks and what holds them

| Risk | What holds it |
| --- | --- |
| A cut word stays in the file | The check above. Tests cut words in many kinds of place, from justified lines and scans to bookmarks and form fields, and read the copy with pdf.js |
| A page uses something the core does not know | The page becomes a picture. Nothing is guessed |
| Text that was not marked is lost or changed | In random cuts over 40 files, the letters that went missing in pdftotext were those that were cut |
| The gap gives the name away | Equal bars. A test makes two letters that differ only in the name and compares the copies byte by byte: they are the same |
| The person believes more than is true | The report starts with what is still in the copy, and names what could not be checked |
| A harmful file | It is only read as data, scripts in it are never run, and one that draws itself without end is stopped. The content policy allows scripts and connections from the site itself only |
| The file leaves the computer | There is no server. The browser check fails if anything outside of the site is asked for |

## Tried on real files

The test files of [x-ray](https://github.com/freelawproject/x-ray), 27 court documents with good and bad redactions, were used during the work. The core reads the same letters from them as pdftotext. Its finds agree with the answers that come with the files, and it lists two more places that are covered and readable. These files hold real names and are not in this repository. On 13 other files, made by Chrome, LibreOffice, Ghostscript and cairo or taken from a Linux system, it raised no false alarm.

## What it does not hold

- Where a line breaks was decided when the old word was there, and so was the width of a table column. Both stay.
- In fonts that are not TrueType, the shapes of letters that only the cut words had stay in the font. The report lists them.
- Some programs write files in which letters have no names. Words in them look like nonsense, and a search does not find them. Marking by hand works.
- A line that has no room to be set again keeps its gap. The report says how many.
