---
name: zani
description: Rig and animate the moving graphics of web and iOS apps - mascots, characters, icons, toggles, loaders, success checks, progress rings and scenes - from an SVG or from basic shapes. Use when asked to make any of these move, react to taps, idle, blink, jump, celebrate or show progress, to add motion to an SVG, or to fix how a .motion.json animation looks or feels.
---

# Zani

You write one readable file, `name.motion.json`. The `zani` command checks it, draws it so you can see the motion, and compiles it for the web and Swift players.

You can't feel motion from numbers. Never call an animation finished until you have looked at a filmstrip of it.

## The loop

1. **Bring in the art**: `zani art art.svg` says what in a drawing will get in the way, with `--for biped`, `pet`, `side` (a character from the side), `quadruped` (an animal on four legs) or `scene` where one of them fits. If the art is still to be made, or is a picture that was traced, [art.md](art.md) says how to cut up objects, scenes and characters, with prompts for image tools: read it before drawing anything yourself, or hand it to whoever draws. It also says how to go from an idea to an animation with [an image model](art.md#with-an-image-model), and how to turn [any picture somebody gives you](art.md#any-picture-as-the-start) into a character that can move. `zani film art.svg --width 800` shows what an SVG looks like. For a person or an animal whose pieces have the usual names, `zani rig art.svg --for biped` (or `pet` or `side`) does steps 1 to 3 at once: go on with 4. If the character stands in a scene, put it in a group and name that: `zani rig art.svg --for side --part child` rigs the child and leaves the rest as it is. For anything else `zani import art.svg` turns it into parts. Build plain graphics such as buttons and rings from basic shapes yourself. Look with `zani film a.motion.json --rest --width 500`, which shows the bare drawing, without motions, states or drives: a ring is full and a badge is there, whatever they show later. When the drawing changes later, `zani import art.svg --into a.motion.json` puts the new shapes and colors in and leaves the rest alone.
2. **Rig** it: parents, pivots, limbs, names. `zani rig` also takes an imported file, once you have named its pieces.
3. **Animate**. A character with the usual part names can borrow its moves, so for people and pets **read [characters.md](characters.md) now**. For everything else use verbs first, then poses, and raw `tracks` only when neither fits.
4. **Check**: `zani check a.motion.json`. Errors stop the build. Warnings name a motion, a time and a part: go and look at that moment. Hints are a matter of taste, so look and decide.
5. **Look**: `zani film a.motion.json --motion hop --frames 16 --width 220 -o hop.png`, then open the image. Zoom in on anything fast with `--from 0.3 --to 0.5`, and on anything small with `--crop "x,y,w,h"`.
6. **Look at it live**: `zani film a.motion.json --play "0.3:poke,0.6:poke" --to 1.6`. This runs the state machine, including interruptions, and marks what is sent to the app. `--inputs "unread=5,title=Well done, Mia"` opens it with values, the way an app does, while `--play "0:unread=5"` is a change right after opening, which plays. White or pale art needs `--back "#e5e8ef"` to be seen, and a dark color shows it on a dark screen.
7. **Hand over**: `zani preview a.motion.json` opens a page where a person can play, tweak and leave notes. Its "Joints" button lets them drag pivots, limbs and hoses while a motion plays, which is quicker than describing a joint that looks off. For a borrowed motion the page offers to copy it into the file first, so expect motions there that you didn't write. `zani notes a.motion.json` lists the notes. Fix each one, then mark it with `--done 1`.
8. **Ship**: `zani build a.motion.json`. Where Zani has no player, such as Android, Flutter or React Native: `zani export a.motion.json --format lottie --motion hop -o hop.json`, one file for each motion the app needs. Those are recordings, without inputs, taps, drives or words.

[examples/ui](../examples/ui) has a toggle, a star rating, typing dots, a loader with success and failure, a progress ring, a paper plane that flies a loop, a reward whose points roll up, a week of bars and a bell with an unread badge. [gift](../examples/gift) is a box that bursts open, [harbor](../examples/harbor) a scene with clouds, waves and a boat that goes as far as the app says. Start from the nearest one. If that folder isn't there, this page is enough.

People can change values from the preview page while you work, so read the file again before you edit it, and change only what you need to.

## The file

Comments are allowed. All coordinates are canvas coordinates in the rest pose, y pointing down, so you draw everything where it appears and never do parent-relative maths.

```jsonc
{
  "format": 1,
  "name": "Dot",
  "size": [200, 200],
  "colors": { "skin": "#4f7cff", "ink": "#1b2238" },   // use as "$skin"
  "parts": [                                            // back to front
    { "id": "shadow", "shape": { "ellipse": [100, 180, 40, 5] }, "fill": "#00000022" },
    { "id": "root", "pivot": [100, 180] },              // no shape: only a handle to move
    { "id": "body", "parent": "root", "pivot": [100, 180], "shape": { "ellipse": [100, 130, 50, 50] }, "fill": "$skin" },
    { "id": "eyeL", "parent": "body", "shape": { "ellipse": [84, 122, 6, 9] }, "fill": "$ink" },
    { "id": "eyeR", "parent": "body", "shape": { "ellipse": [116, 122, 6, 9] }, "fill": "$ink" }
  ],
  "rig": { "root": "root", "body": "body", "eyes": ["eyeL", "eyeR"], "shadow": "shadow" },
  "motions": {
    "idle": { "loop": true, "beats": [{ "do": "breathe" }] },
    "hop": { "beats": [{ "do": "anticipate" }, { "do": "jump", "height": 50 }, { "do": "squash" }, { "do": "settle" }] }
  },
  "inputs": { "poke": "trigger" },
  "layers": {
    "body": {
      "start": "idle",
      "on": { "poke": "hop" },
      "states": { "idle": { "motion": "idle", "fade": 0.25 }, "hop": { "motion": "hop", "then": "idle" } }
    }
  },
  "taps": { "body": "poke" }
}
```

### Parts

| Field | Meaning |
|---|---|
| `shape` | SVG path data, `{"ellipse": [cx, cy, rx, ry]}` or `{"rect": [x, y, w, h, radius]}` |
| `fill` | `#rrggbb`, `#rrggbbaa`, `$name`, or a gradient: `{"linear": {"from": [x, y], "to": [x, y]}, "stops": [[0, "$a"], [1, "$b"]]}`, `{"radial": {"center": [x, y], "radius": r}, "stops": [...]}` |
| `stroke` | `{"color", "width", "cap": "round"\|"butt", "join": "round"\|"miter", "dash": [12, 8]}`. `dash` is the length of a dash and of the gap after it, along curves too. For dots, `"cap": "round", "dash": [0, 10]`. Dashes stay in place while `start` and `end` move |
| `parent` | Moves with that part. Drawing order still follows the list |
| `pivot` | The point it turns and scales around. Default: the centre of its shape |
| `offset` | Nudges the part and its children without redrawing |
| `rotate` | Degrees it is turned at rest, for what is drawn upright and leans. Motions turn it from there, so 0 is still rest |
| `opacity` | 0 to 1. A parent's passes on to its children, each by itself, so parts that lie over each other show through while a group fades: keep such a fade under 0.2s, and let it move or grow as well. To hide a part, use the same property at rest and at the end of its motions: one that starts at opacity 0 and ends at scale 0 flashes up when both fade back |
| `evenOdd` | `true` cuts holes where a path overlaps itself |
| `text` | One line of words instead of a `shape`: see [Words and numbers](#words-and-numbers) |
| `repeat` | `{"times": 7, "by": [46, 0]}` on a part called `bar#` makes `bar1` to `bar7`, each 46 to the right of the one before. Draw the first. Parts with a `#` name inside it need no `repeat` of their own: `{"id": "label#", "parent": "bar#", "text": {"value": "{day#}", …}}` shows `day1` in the first and so on. For a part that came from an SVG, add the `#` to its name here: `zani import --into` still finds it as `bar` |
| `clip` | Shows only what falls inside another part's shape, such as a tongue in a mouth. The other part needs no `fill` if it is only there for this. It holds for children too: to keep a whole scene inside a rounded panel, give the group its parts hang on a `clip` |
| `mirror` | For symmetrical drawings, draw only the left half. `"twin"` adds a second part on the other side: `armL` gets an `armR`. `"join"` adds the other half to the same part, for things that always move together. The mirror stands at `axis`, a field beside `size`; default: the middle |
| `morphs` | Named alternative shapes. They need the same path commands in the same order as `shape`. For a smooth change, keep the handles on both sides of each smooth point equally long in both. `"morphs": {"lick": "M54 196C…Z"}` on a part called `flame` is moved by `"flame.lick": 1` |
| `limb` | An arm or leg: `{"from": [x, y], "to": "footL", "bend": 1, "slack": 0.05}`. Give the part a `stroke` and no shape. It joins a point on its parent to the pivot of another part and bends by itself, with a knee or elbow. `slack` is how much longer it is than the way it spans at rest: 0.05 stands with bent knees, 0.006 nearly straight. With `"bend": 0` it has no joint and stretches and shrinks instead, for a leg too short for a knee |
| `hose` | An arm, leg or tail that bends in a smooth curve instead. See [characters.md](characters.md) |
| `jiggle` | `true`, or `{"stiffness": 180, "damping": 9, "amount": 0.5, "limit": 30}`. Swings when its parent moves. Put the `pivot` at the root of the ear, leaf or tail and the `tip` at its end |
| `route` | A line to travel along: `{"path": "M20 80C60 80 90 40 140 20", "turn": true}`, or `{"path": {"ellipse": [120, 120, 80, 80]}}` to go round, starting at the top. `{"along": "road"}` takes the shape of another part, such as a road in the drawing. Draw the part where the line starts, facing the way it sets off. `"plane.travel": 1` moves it to the end at a steady share of the length, and `turn` makes it face along the line. Without a `pivot`, it turns around the start. A closed line can be looped, and `travel` can be driven by a number: the dot at the tip of a gauge |
| `turn`, `depth`, `stiff` | For a head that looks round: see [characters.md](characters.md#looking-round) |
| `bones` | Bends the shape along a list of parts instead of moving it rigidly. Each bone needs a `pivot` and a `tip`. A point follows the bone it is nearest to, so what lies between one bone's `tip` and the next one's `pivot` does the stretching. For a leg and foot drawn as one shape, end the leg's bone well above the foot, or the foot gets crushed. `{"chest": 1, "armL:1": 0.3}` also says how far it goes along with each, from 0 to 1: the shoulder of a jacket follows the arm by at most 30%, and `chest` holds the rest. At least one bone needs a 1 |
| `edge` | For an outlined shape that folds, such as a leg: `"edge": "legL"` on `legL` itself, or on a part with only a `stroke` that goes round `legL`. The shape then covers its edge wherever it lies over itself, so that no line crosses a bent knee. A shape without a stroke that names itself closes the holes that its folds would leave. `zani rig` writes both |

`rig` tells the verbs which part is which: `root`, `body`, `eyes: [...]`, `feet: [...]` and `shadow`. You can leave out any that already have that name (`footL` and `footR` for feet). Fill in `feet`, or nothing bends the knees in a crouch, `jump` can't level them and `check` can't see them slide.

Set up a standing character like this: `root` with its pivot on the floor, `body` in `root` with its pivot low down, feet in `root` (so they stay planted when the body squashes), face and arms in `body`, legs as limbs in `body` that reach `to` each foot. If a knee or elbow bends the wrong way, flip `bend`.

### Words and numbers

```jsonc
{ "id": "total", "text": { "value": "{number} XP", "at": [120, 151], "size": 22, "width": 116 }, "fill": "$paper" },
{ "id": "label", "text": { "value": "{label}", "at": [120, 194], "size": 18, "width": 200 }, "fill": "$ink" }
```

In one color. `at` is where it goes, with y halfway up the capitals: give it the centre of a button or a ring and it sits in the middle. Also `weight` (100 to 900, default 700), `align` (`"left"`, `"center"`, `"right"`), `decimals` and `font`, a family the app has loaded. The default is the device's own font, which writes every language and looks a little different on each platform.

- `{number}` is the part's own number. Count with `"pose": { "total.number": 50 }`, or have it roll to whatever the app sets: `{ "input": "points", "move": "total.number", "from": [0, 100000], "to": [0, 100000], "smooth": 0.7 }`. Changing back to a state that doesn't mention it takes it back to 0, so stay in the state or hide the text first. `settle` leaves it alone. To count up to what the app sets, see [Values from the app](#values-from-the-app).
- `{name}` is an input: a number as it is, or words. `"inputs": { "label": "Nice work!" }` declares words, and the app sets them: `set("label", "...")`.
- Words belong to the app, in the person's language. Write only a stand-in here, and give the text a `width`: anything longer shrinks to fit. For titles and sentences add `"lines": 2`, so that it goes on to a second line, at a space or a hyphen, before it shrinks. The lines spread evenly around `at`; with `"valign": "top"` the first stays there and the rest go below, and with `"bottom"` the last does. Film the longest ones you expect, in German for one, with `--inputs "label=..."`: below about 11 points nobody can read them.
- Units belong to the app too, along with their space: `"{number}{unit}"`, where the app sets `" min"` or `"분"`.
- `"max": 99` shows anything above it as 99+. `"zero": false` lets an input that goes to 0 go on showing what it was, for a badge that shrinks away.
- A text has one color and one size, and nothing can fit itself to how wide it comes out. Give a pill room for the longest word, and split "8" and "/ 10" in two only if the first is right-aligned and the second left-aligned. A count that gains a digit gets wider as it goes, so size it for the last one.
- Numbers get the separators of the device's language. For a year, or anything else that shouldn't have them, use words.
- Taps go through a text to what is behind it.

### Motions

A motion is a list of beats that play one after another. A beat has a verb (`do`), a `pose`, or both.

- `pose`: values to reach, as `"part.property": value`. Properties are `x`, `y` (distance from rest), `rotate` (degrees, clockwise), `scaleX`, `scaleY`, `scale` (1 is rest), `opacity`, any morph name (0 to 1), `fill` and `stroke` (a color: `"disc.fill": "$done"`), and `start` and `end`, which cut a stroke short (0 is its first point, 1 its last; an ellipse starts at the top and runs clockwise). A part with a `route` also has `travel`: how far along it is, from 0 to 1. A text with `{number}` has `number`. Values are measured from rest, not from the previous beat.
- `*` in a name means both sides: `"arm*.rotate": 20` lifts both arms outwards, because the right side is mirrored.
- `#` in a name means every number: `"dot#.y": -8` moves `dot1`, `dot2`, `dot3` and so on. With `"stagger": 0.1` on the beat they take turns, 0.1 seconds apart in the order of their numbers, and the next beat waits for the last one. Below 0, the last goes first.
- `for`: seconds. `at`: start time, to overlap an earlier beat.
- `ease`: `inOut` (default), `in`, `out`, `sine`, `sineIn`, `sineOut`, `overshoot`, `linear`, `rise` and `fall` (the two halves of a throw), `hold` (stays, then switches at the end), a curve `[x1, y1, x2, y2]`, or `{"spring": 2}` for two wobbles.
- `lag`: `{"armL": 0.05}` makes that part trail behind. Small lags of 0.02 to 0.08 on arms, heads and faces remove stiffness.
- `send`: a name the app hears when the beat starts, to time a sound or a haptic by. The state a layer opens in keeps quiet about what it sends at time 0, so a switch doesn't report "off" when the screen appears.

Beside `beats`, a motion can have:

- `loop`, `duration`: for idles. A loop has to end where it starts.
- `alternate`: plays it once more with left and right swapped, so a sway or a dance needs only half the work.
- `lag`: the same as on a beat, for all of them and for `tracks`.
- `stagger`: each numbered part plays all of the motion a little after the one before it. In a loop the wave runs round without a seam. For typing dots, equalizer bars, and lists that appear row by row.
- `essential`: see reduced motion below.
- `tracks`: raw keys, `{"head.rotate": [[0, 0], [0.4, 12, "out"]]}`. The ease belongs to the way to that key. A first key that isn't 0 starts it away from rest. To send something from a motion made of tracks, add a beat that only waits: `{"do": "hold", "at": 0.35, "send": "land"}`.

`settle` moves everything that beats listed above it have moved. To time one part yourself, such as eyes that stay happy into the landing, list its beats after the settle and give them an `at`.

| Verb | Options (default) | What it does |
|---|---|---|
| `anticipate` | `for` 0.24, `amount` 0.16 | Crouches before a move. Feet stay put |
| `jump` | `for` 0.56, `height` 80, `amount` 0.12 | Pushes off, flies on a true arc, levels the feet, shrinks the shadow. A `pose` with it is reached at the top |
| `squash` | `for` 0.09, `amount` 0.22 | Takes a landing or impact |
| `settle` | `for` 0.55, `times` 1.5 | Brings everything the motion changed back to rest with a wobble: colors, opacity and `travel` too. End most reactions with it. What should last, such as a new color, goes in a beat listed after it, with an `at` |
| `hold` | `for` 0.2 | Waits |
| `blink` | `for` 0.17, `amount` 0.92 | Closes and opens `rig.eyes` |
| `breathe` | `for` 2.4, `amount` 0.025, `times` 1 | Swells and relaxes. Loops cleanly |
| `sway` | `for` 2.4, `angle` 3, `times` 1 | Rocks from side to side. Loops cleanly |
| `shake` | `for` 0.45, `angle` 10, `times` 3 | Quick rotation that dies away |
| `pop` | `for` 0.38 | Appears: grows from nothing with a small overshoot |
| `vanish` | `for` 0.2 | Disappears: shrinks to nothing |
| `draw` | `for` 0.4, `ease` | Draws a stroke from its first point to its last. For checks, underlines and signatures. For a trail behind a part, give it the same path as the part's `route`, and move both in one beat: `{"do": "draw", "part": "trail", "pose": {"plane.travel": 1}, "for": 1.2}` |
| `count` | `for` 0.9, `ease` (`sineOut`) | Brings in what drives set for a part and everything in it: numbers count up, bars grow, rings fill. See [Values from the app](#values-from-the-app) |
| `spin` | `for` 0.9, `angle` 360 | Turns at a steady speed. Loops cleanly after full turns |
| `drift` | `for` 12, `angle` 0, `distance` | Moves on and on at a steady speed, to the right or at an `angle`. It leaves the canvas on one side and comes back on the other, for clouds. With a `distance`, such as the length of one wave, it starts over after that, which can't be seen in a pattern that repeats. Loops cleanly |
| `walk`, `trot`, `run` | `for` 0.96, 0.56 and 0.6, `distance`, `height` | Steps in place (`trot` for four feet only), seen from the side, with `rig.feet` on the ground and the body going up and down. The arms are yours to swing. See [characters.md](characters.md#from-the-side) |
| `start` | `before` "walk" | The first steps of a walk or a run, from standing still until its round of steps begins, on a ground that gets up to speed evenly. It takes as long as it takes. See [characters.md](characters.md#setting-off-and-coming-to-a-stand) |
| `stop` | `after` "walk", `foot` | The last steps of a walk or a run, from the moment that this foot comes down until all of them stand, on a ground that slows down evenly. It takes as long as it takes. See [characters.md](characters.md#setting-off-and-coming-to-a-stand) |
| `pulse` | `for` 0.5, `amount` 0.08, `times` 1 | Grows a little and comes back |

Every verb except `jump`, `settle` and `hold` takes `"part": "name"` to act on something other than `rig`'s part.

### Reacting

- `inputs`: `"trigger"`, or a starting value (`false`, `0`, or words for a [text](#words-and-numbers)). `{"value": 0, "smooth": 1.2}` is a number that takes about that many seconds to get to what the app sets. See [Stages](#stages).
- `layers` run at the same time and add up, so keep blinking in its own layer and it carries on through a jump. Each has a `start` state and `states`.
- A state plays a `motion`, moves on to `then` when it ends, and leaves early by `on: {"trigger": "state"}` or `when: [{"input": "happy", "is": true, "to": "smile"}]` . For numbers there are `above` and `below`, which make a range together, and `rises` and `falls`, for the moment the app changes it: `{"input": "unread", "rises": true, "to": "ring"}`. Values given at the start don't count as a rise.
- `at` lets a condition wait for a moment of the state's motion, in seconds, or a list of them: `{"input": "busy", "is": false, "at": 0, "to": "done"}` finishes the round of a spinner before it leaves. In a motion that walks or runs it can be the name of a foot, for when that comes down.
- A condition can go by another layer instead of an input: `"body.walk"` is true while the layer `body` is in its state `walk`. `{"input": "body.walk", "is": false, "to": "still"}` changes in the same step as `body` does.
- `on` and `when` beside `states` work from any state. Of the conditions in a list the first that holds decides, so put the strict ones first: above 99, then above 9, then above 0. A state's own come before those beside `states`.
- `speed` on a state plays its motion faster (2), slower (0.5), backwards (-1) or not at all (0). Between states with the same motion it goes on from where it is, and `fade` is how long it takes to change its pace: see [There and back](#there-and-back). Backwards, `then` comes when it is back at the start, and nothing is sent to the app.
- A state may name itself in `on`, to start over on every tap.
- A motion that has ended holds its last pose until the state changes. A state without a `motion` does nothing but wait.
- `fade`: seconds to blend into a state, 0.14 by default. Interruptions keep their speed, so nothing pops, and a steady growth that is left at full speed overshoots by itself. It belongs to the state that is entered, whichever it comes from. But a short fade yanks a character out of the air. Use about 0.3 for reactions that can interrupt a jump or a raised arm. It costs nothing when starting from rest.
- `drives` is a list beside `layers`. Each lets an input move a property, a morph or a color directly: `{"input": "lookX", "move": "face.x", "from": [-1, 1], "to": [-10, 10], "smooth": 0.2}`. `smooth` is roughly the seconds it takes to catch up: 0.2 if you leave it out, and 0 for at once. Use drives for what can be anywhere in between: gazes, moods, progress and gauges. For a choice between places, such as tabs, use states with a `fade`. The input is held within `from` first and smoothed after that, so something that shows from 0 to 1 takes all of `smooth` to appear, however far the input goes. A condition doesn't wait for a smoothed drive: `above: 0.99` holds as soon as the app sets 1, long before the boat is there. Put the `smooth` on the input instead. Drives on the same property add up, for `opacity` and `scale` by how far each is from 1. So when the two halves of a -1 to 1 input differ, write one drive from `[-1, 0]` and one from `[0, 1]`. With `#` in `move`, `stagger` is how much further the input has to be for each next part: `{"input": "stars", "move": "full#.scale", "from": [0, 1], "to": [0, 1], "stagger": 1}` fills star 3 between 2 and 3. With `#` in `input` too, each part has its own: `{"input": "day#", "move": "bar#.scaleY", …}` lets `day1` move `bar1`. With `#` in `input` alone, `day1`, `day2` and so on add up in one property: `{"input": "day#", "move": "total.number", …}`.
- A drive with `is` instead of `from` is for one value: with it the property is at the second of `to`, with any other at the first. `{"input": "today", "is": "#", "move": "bar#.fill", "to": ["$quiet", "$strong"]}` colors the bar whose number is `today`, and moves the color along when that changes. It works for true and false too.
- `taps`: what a tap on a part does. `"body": "poke"` fires a trigger, or flips the input if it is `true` or `false`. `"plus": { "level": 3 }` sets inputs to values, and in `"star#": { "stars": "#" }` every star sets its own number. A trigger can go with the values: `"tab#": { "tab": "#", "tapped": true }`. The app hears what each tap sets (`onChange`), even if it was that already, so a tap on the open tab can scroll to the top. It can set the same input itself. Children count as their parent unless they have their own. The hollow inside a line can't be tapped, nor a part with opacity 0: for a larger target, add a shape filled with `#ffffff00`. Try it with `--play "0.3:@60/40"`, which taps that point.

A switch with two resting states, which can be flipped back at any moment, lets `fade` do the travelling. Each motion is just the place to be:

```jsonc
"inputs": { "on": false },
"taps": { "track": "on" },
"motions": {
  "on":  { "tracks": { "knob.x": [[0, 50]], "track.fill": [[0, "$on"]] } },
  "off": { "tracks": { "knob.x": [[0, 0]] } }
},
"layers": { "switch": { "start": "off", "states": {
  "off": { "motion": "off", "fade": 0.22, "when": [{ "input": "on", "is": true, "to": "on" }] },
  "on":  { "motion": "on", "fade": 0.22, "when": [{ "input": "on", "is": false, "to": "off" }] }
} } }
```

A choice between more than two, such as tabs, puts the conditions beside the states: `"when": [{ "input": "tab", "is": 1, "to": "at1" }, { "input": "tab", "is": 2, "to": "at2" }, …]`, with `"at2": { "motion": "at2", "fade": 0.3 }` and so on. A tap halfway turns the mark round smoothly.

### There and back

What opens in several steps, such as an envelope whose flap turns and whose letter rises after it, shuts by the same steps backwards. One motion is enough, and it can turn round at any moment:

```jsonc
"envelope": { "start": "shut", "states": {
  "shut": { "when": [{ "input": "open", "is": true, "to": "open" }] },
  "open": { "motion": "open", "when": [{ "input": "open", "is": false, "to": "closing" }] },
  "closing": { "motion": "open", "speed": -1.5, "then": "shut", "when": [{ "input": "open", "is": true, "to": "open" }] }
} }
```

Sparks and confetti look wrong backwards. Give them a layer of their own, which only plays on the way out.

With `"speed": 0` a loop stops where it is and goes on from there. This is a street that goes past only while somebody walks:

```jsonc
"street": { "start": "still", "states": {
  "still": { "motion": "street", "speed": 0, "fade": 0.25, "when": [{ "input": "walking", "is": true, "to": "going" }] },
  "going": { "motion": "street", "fade": 0.25, "when": [{ "input": "walking", "is": false, "to": "still" }] }
} }
```

Behind a borrowed `walk`, which takes a first step and a last one, the street has to go by the walker and not by the input: see [Setting off and coming to a stand](characters.md#setting-off-and-coming-to-a-stand).

### Stages

A plant that grows with a number has stages: first the stem, then the leaves, then the flower. The app may set 100 at once, and everything would come at the same time. An input with a `smooth` passes through all the numbers in between, for drives, `above` and `below`, and texts alike, so the order stays:

```jsonc
"inputs": { "progress": { "value": 0, "smooth": 1.2 } },
"drives": [{ "input": "progress", "move": "stem.scaleY", "from": [0, 70], "to": [0, 1] }],
"layers": { "flower": { "start": "bud", "states": {
  "bud": { "motion": "bud", "when": [{ "input": "progress", "above": 70, "to": "bloom" }] },
  "bloom": { "motion": "bloom", "when": [{ "input": "progress", "below": 70, "to": "bud" }] }
} } }
```

Its drives follow it closely, without a `smooth` of their own. `is`, `rises` and `falls` go by what the app has set. What the app opens it with is there from the first moment. A trigger can't add to a number: the app counts and sets it.

### Effects

Draw everything where it ends up, and let it come from where it starts. `opacity` at 0 or `scale` at 0 in the state before keeps it out of sight.

- **A burst**: hang the stars on a group whose `pivot` is the opening they fly out of. `"stars.scale": [[0, 0.05], [0.35, 1.1, "out"], [0.6, 1]]` sends them all outwards, each on its own line. Let them fall afterwards with `"star#.y"` and a small `stagger`.
- **Smoke, bubbles, sparks that keep coming**: a few parts with a `#` name on top of each other at the source, in a loop with a `stagger`. Clear at both ends, so nobody sees them go back: `"puff#.y": [[0, 0], [1.5, -120, "sineOut"]], "puff#.opacity": [[0, 0], [0.2, 1], [1.5, 0, "in"]]`.
- **A gleam that crosses something**: a slanted white shape at 50% beside it, with `clip` set to what it crosses. Move its `x` across, in a layer of its own whose states have `"fade": 0`, or it crosses once more on its way back.
- **Endless scenery**: `drift`, each speed in a layer of its own. Slower is further away. Houses drawn once go on for ever as `houses#` with `"repeat": {"times": 3, "by": [960, 0]}` and a `drift` of `"houses#"` by the same `distance`. To stop it, set its [`speed` to 0](#there-and-back): a state without the `drift` sends it rushing back to the start.
- **A stem that grows, a flame that flickers**: one shape with `bones`, a chain of handles from the root to the tip, each the `parent` of the next. Scale them from 0 to 1 one after another and it grows along its curve. A `sway` with more `lag` on each lets it lick. Bones are for one chain: where it forks, the branch is a shape of its own, or the outline tears.
- **Flying things that leave** have to go right off the canvas, or through a `clip`.
- **Hidden for now**: every state of the layer in which it doesn't show has to keep it hidden, those on the way as well. Hide the group rather than each piece in it.
- **Hidden behind something**: what waits inside a box is dragged across the picture by the `fade` when the next state puts it elsewhere. Let it go back while it can't be seen, at the end of the motion that hides it: a key with the ease `hold` jumps.
- **Something growing stronger**, such as a rocket that shakes more and more: keys that swing further each time, `[[0, 0], [0.05, 1], [0.1, -1], [0.15, 2], [0.2, -2]]`, or two `shake` beats, the second with a larger `angle`.

### Values from the app

Scores, percentages and charts end where the app says, so a motion can't name the value. Let drives put everything where it belongs, and `count` bring it in:

```jsonc
"drives": [
  { "input": "score", "move": "score.number", "from": [0, 100000], "to": [0, 100000], "smooth": 0 },
  { "input": "percent", "move": "percent.number", "from": [0, 100], "to": [0, 100], "smooth": 0 },
  { "input": "percent", "move": "ring.end", "from": [0, 100], "to": [0, 1], "smooth": 0 }
],
"motions": {
  "away": { "tracks": { "card.opacity": [[0, 0]], "card.y": [[0, 20]], "card.driven": [[0, 0]] } },
  "show": { "beats": [                                  // the "fade" of its state brings the card in
    { "do": "count", "part": "card", "at": 0.25, "for": 1 },
    { "do": "pop", "part": "badge" }
  ] }
}
```

- `count` takes everything its part and the parts in it get from drives with a `from`, and brings it from the low end to the full amount. All of it ends together, on time, whatever the numbers are, so the next beat can follow on. With `"part": "col#"` and a `stagger`, columns grow in turn.
- It moves the property `driven`, from 0 for none to 1 for all. Hold it at 0 in the state before, as above. The app can set the values together with the trigger, and showing it again counts from 0 again.
- With `"smooth": 0` the count alone does the timing. Give a chart that changes later some `smooth`, and it moves to new values too.
- Colors, and drives with `is`, are choices rather than amounts and don't wait for the count.
- If it can be shown again while it is still up, the new value would show for a moment before the count starts. Put the count in a layer of its own whose states have `"fade": 0`, on the same trigger, and leave the card's movement in the first layer. That suits numbers and rings. A bar that moves would jump, so keep its fade and count it with `"ease": "out"`.
- An input can't be worked out from others: the app sends the 80% along with the 8 and the 10.
- A bar with round ends grows best as a line: a wide `stroke` with `"cap": "round"`, moved by `end`. For a flat foot and a round top, slide a whole bar up behind a `clip`. A ring with round ends looks closed from about 97%, so use `"cap": "butt"` if that matters.

### Light and dark

`zani build` writes the `colors` into the file. Either build two files from two sets of `colors`, or let the app set `"dark": false` and give each color that changes a drive: `{"input": "dark", "is": true, "move": "$paper", "to": ["$paper", "$paperDark"], "smooth": 0}` changes every fill and stroke that is written as `$paper`. `"move": "#ffffff"` does the same for a color without a name, and `"card.fill"` changes one part. A `smooth` of 0.6 turns day into evening. For a gradient, such as a sky, lay the same shape over it in the other colors and drive its `opacity`. Only one drive at a time can change a color, so where another does already, such as a leading bar's, choose colors that suit both. See-through ones often do.

### Reduced motion

People can ask their device for less motion, and both players listen. Motions, state changes and drives then skip to where they end up, and a loop stops at its first pose, all of it. Start a loop in a pose that can stand still. In motions that don't loop, and in drives, colors, opacity and drawn lines still play, and so do looks, so don't use opacity for half of a movement: a tear that fades in but can't fall is a dot. Give a motion `"essential": true` if standing still would hide what it means: a loader has to turn, a dancing mascot doesn't. A celebration becomes one still picture, so let the app say in words what it is about. Check with `zani film --reduced`.

## What good motion looks like

- **Wind up, act, recover.** A reaction needs all three. Give the wind-up about 0.2s, the action less than you expect, and the recovery the most time.
- **Something always trails.** If every part starts and stops together, it looks mechanical. Add `lag` or `jiggle`.
- **The face acts too.** Change the mouth or eyes on every big reaction.
- **Idles are quiet.** If you notice the idle, halve it. Use `amount` under 0.03 and `angle` under 2.
- **Touch gets an answer at once.** Something must visibly change within 0.1s of a tap.
- **UI is quicker than characters.** 0.15 to 0.4s, with little or no overshoot. Let a color or a drawn line carry the meaning, and add movement only where it helps.
- **Color alone isn't enough.** Give on and off, or right and wrong, a different shape too.

Read a filmstrip in this order: Do the silhouettes read on their own? Do planted feet stay planted? Is the widest gap between frames where the action is? Does it end in the pose it started from? `--trail handL,handR` dots the path of a part's pivot: arcs look alive, straight lines and kinks don't. To follow the end of a one-piece arm, give it a child there with an `id` and a `pivot` and no shape.

## Playing it

Web:

```js
import { mount } from "zani";
const dot = mount(canvas, await (await fetch("dot.compiled.json")).json(), {
  inputs: { on: true },      // what already holds: opens there, with no animation on the way
  onEvent: (name) => { if (name === "land") playThud(); },      // whatever beats `send`
  onChange: (input, value) => { if (input === "on") save(value === 1); },      // what taps set
});
dot.fire("poke");
dot.set("lookX", 0.5);
dot.unmount();
```

Without a bundler, copy `web.js`, `canvas.js`, `wrap.js`, `player.js`, `doc.js` and `path.js` from Zani's `dist` into one folder of the site, and `import { mount } from "./zani/web.js"` in a `<script type="module">`. The page has to come from a server: `file://` loads neither.

The canvas holds the room for the highest jump, so a character fills only part of it: about 60% of the height. Plan the layout around the character, and let the empty part lie over what is next to it. For people who use the keyboard, give a canvas that can be tapped `tabindex="0"` and `role="button"`, and call `fire` on Enter.

Look at it on the color of every screen it is for, with `--back "#14161c"`. Dark hair with a dark outline is gone on a dark one: put a light rim behind it, or a light shape behind the character.

SwiftUI:

```swift
import Zani
@State private var dot = ZaniPlayer(try! ZaniDoc(contentsOf: url), inputs: ["on": 1])   // url of dot.compiled.json
ZaniView(dot)
dot.fire("poke")
dot.onEvent = { name in if name == "land" { playThud() } }
dot.onChange = { input, value in if input == "on" { save(value == 1) } }
```

Both handle taps from `taps` and reduced motion by themselves. Screen readers see one picture, so give the canvas or view a label that says what it shows, [words](#words-and-numbers) included, and change it when they do. There are no bitmaps, blurs or shadows inside an animation: put the canvas or view on a card of the app's own if it needs a shadow.
