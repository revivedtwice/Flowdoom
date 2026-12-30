# How I made Flowdoom

I've made multiple attempts at innovative rendering in Flowlab. After old attempts at making spritestacked games, an isometric renderer for an upcoming TSOA game (That one will come out, someday, don't worry), and testing early 3D room rendering, it really seemed like a far-off goal to fully rebuild something as complex as Doom on Flowlab, which doesn't have support for 3D at all. Thanks, however, to brickccentric for sparking my interest in picking that idea back up with the 3D graphics renderer! Also, thanks to all my amazing teachers, college really allowed me to learn new ways of thinking about how to properly write code, and to all the people who have been supporting me and brainstorming with me so that this could become real :) (Oh yeah, this whole project started as a possible submission for a Languages and Compilers assignment, but I ran out of time for that, so I kept planning and improving it in my free time.)

There are two main versions I have gotten good results with: the first semi-complete version of Flowdoom, which ran without custom behaviors, and the second, polished and revamped build, which actually makes full use of custom behaviors and Haxe to improve most aspects and have much nicer rendering. Both still followed the same idea, though: extracting the levels, art and sounds from Freedoom, rewriting Doom's rules from scratch, converting all of them into Flowlab behaviors and sprites, running tests on a simulator, fixing the code (Both the rules and the converter) and importing it into Flowlab.

## WADs

The WADs are pretty straightforward to work with, since they only hold the level info, textures, sprites and sounds, while the code is in the engine itself. This is by far the easiest step: splitting the WAD's info into tables, which later turn into behaviors, number lists and sprites.

## Doom's behavior

All of the rules for Doom, like a Demon's health and speed, had to be put into tables, which are later used by the code. Adding new content is really easy, just adding a new row is enough for most of it.

## The great converter of Doom (And despair)

It's another of the things that made this possible. It converts JavaScript into import code for Flowlab. If you were wondering why the code looks so crazy, that's because of it. It ensures the behaviors are placed correctly on the grid, so that they run in the order the source JavaScript ran.

Also, there are a few converting [scripts](../scripts) I have made over time. These are the ones that only V2 uses:

| Script | What it does |
| --- | --- |
| [pack.mjs](../scripts/pack.mjs) | Turns a level into a number list |
| [sheets.mjs](../scripts/sheets.mjs) | Cuts walls and rotates floors into spritesheets |
| [merge.mjs](../scripts/merge.mjs) | Joins similar textures |
| [spread.mjs](../scripts/spread.mjs) | Splits the textures between the object types |
| [short.mjs](../scripts/short.mjs) | Shortens the names in the code, so it fits in a custom behavior |

These five are part of V2's engine, so they don't run on their own (The rest of its code isn't here). There's also [share.mjs](../scripts/share.mjs), which merges Expressions that only differ in numbers so Flowlab loads them faster.

To use the converter (You need [Node.js](https://nodejs.org) 22.2 or newer):

```
node scripts/example.mjs > blocks.json
```

Then import what's inside `blocks.json` in the behavior editor.

To get the art and audio from [Freedoom](https://freedoom.github.io), download it, put `freedoom1.wad` and `freedoom2.wad` in this repository's folder and run:

```
node scripts/assets.mjs freedoom1.wad art
node scripts/sounds.mjs freedoom2.wad sounds-wav
node scripts/music.mjs freedoom1.wad music-wav-1
node scripts/music.mjs freedoom2.wad music-wav-2
```

The audio comes out of the scripts as .wavs, then it's manually encoded to mp3s.

## Version 1

![V1 running in Flowlab: a zombie at the end of a corridor](../assets/screenshots/v1.png)

While expressions can run Haxe, and can do a lot of math by themselves, they can only output one number. I had to calculate multiple numbers in a single expression for the code to run faster, and then split all of it. It also relied fully on 128 raycasts to know what walls were visible. That rendering method was not perfect, but it was pretty much the biggest accomplishment I had made, probably in my whole coding career lol... It worked, however, and despite being slow and rendering roughly, it allowed me to refine it and make the final version (Well, final, it's still in development).

## Version 2

This version improved tons over the previous one, by using custom behaviors to handle most of the math. For this one, despite already having a solid basis on how to approach developing it, I still had to redo most of the converters and code, and remake the sprites in their new format. Thanks to some of my friends and classmates who came over to help me brainstorm, design and even improve/rewrite some of my bad code.

V2 now uses number lists, instead of many numbers joined into one that got split later on. There are lists for the rules, the level, and the current state of the game. The engine now actually uses BSP, the method Doom used to know what to draw. The BSP, along with the erase blending mode, takes care of the rendering, cutting the sprites where they end (Without needing plain strips to cover the edges, like the first version). It's also a heavier way of rendering for the graphics card, though. The scripts now also handle joining similar textures, so that they don't take up extra object types, and there's a final shortener script to make the whole renderer fit within a single custom behavior.

## Testing without Flowlab

This is something I recommend to anyone doing similar crazy Haxe calculations too. Since importing and running code on Flowlab is so slow, just test your code locally:

- [haxekit.mjs](../scripts/haxekit.mjs) runs a custom behavior (Needs [Haxe](https://haxe.org)).
- [simulate.mjs](../scripts/simulate.mjs) runs a whole behavior graph, in the same order Flowlab does.
