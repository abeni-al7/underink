# 1. Cut the drawing commands, not the picture

The simple way to redact safely is to turn each page into a picture and paint bars on it. Nothing can hide in a picture. But the copy is then large and blurred, cannot be searched, and cannot be read aloud by a screen reader. Public offices often have to publish files that can be.

So we take the letters out of the drawing commands and leave everything else as it was. The price is a lot of code that has to understand PDF, and every gap in that understanding could leave a word behind.

Two things keep that risk small. A page with any command we do not follow falls back to the picture. And the finished file is read by a second program before it is offered.
