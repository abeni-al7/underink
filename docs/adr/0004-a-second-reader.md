# 4. Check the copy with another reader

A program that misreads a file while cutting will misread it in the same way while checking. So the check is done by pdf.js, which shares no text reading code with our core. It was already there to draw the pages.

If it finds text under a bar, the copy cannot be saved. We chose to block and not to warn, because the person at the screen cannot judge the finding, and a wrong copy cannot be called back once it is sent.

A blocked copy is annoying when the finding is a false one. The way out is a box over the place, which is said in the report.
