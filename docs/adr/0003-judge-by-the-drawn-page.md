# 3. Let the drawn page decide what is hidden

Tools that look for bad redactions usually search for black rectangles with text beneath. That misses bars made of thick lines, hatching, notes or pictures, and white text on white. It also reports rectangles that lie under the text.

We ask the page itself. If the place of a letter shows one even shade, nobody can see that letter. The commands are used only afterwards, to say why.

This needs every page to be drawn once, which takes time in a long file, and the finder depends on pdf.js drawing the page as others do.
