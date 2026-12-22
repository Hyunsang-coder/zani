---
name: limber
description: Draw, rig and animate vector characters and UI that play live in web and iOS apps. Use when asked to make a mascot, character, icon or button move, react to taps, idle, blink, jump or celebrate, to add motion to an SVG, or to fix how a .limber.json animation looks or feels.
---

# Limber

You write one readable file, `name.limber.json`. The `limber` command checks it, draws it so you can see the motion, and compiles it for the web and Swift players.

You can't feel motion from numbers. Never call an animation finished until you have looked at a filmstrip of it.

## The loop

1. **Draw** the character in its rest pose (or `limber import art.svg`), then look: `limber film a.limber.json --frames 1 --width 500`.
2. **Rig** it: parents, pivots, limbs, `rig`.
3. **Animate** with verbs first. Reach for poses, then raw `tracks`, only when no verb fits.
4. **Check**: `limber check a.limber.json`. Errors stop the build. Warnings name a motion, a time and a part: go and look at that moment.
5. **Look**: `limber film a.limber.json --motion hop --frames 16 --width 220 -o hop.png`, then open the image. Zoom in on anything fast with `--from 0.3 --to 0.5`.
6. **Look at it live**: `limber film a.limber.json --play "0.3:poke,0.6:poke" --to 1.6`. This runs the state machine, including interruptions.
7. **Hand over**: `limber preview a.limber.json` opens a page where a person can play, tweak and leave notes. `limber notes a.limber.json` lists the notes. Fix each one, then mark it with `--done 1`.
8. **Ship**: `limber build a.limber.json`.

People can change values from the preview page while you work, so read the file again before you edit it, and change only what you need to.

## The file

Comments are allowed. All coordinates are canvas coordinates in the rest pose, y pointing down, so you draw everything where it appears and never do parent-relative maths.

```jsonc
{
  "limber": 1,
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
| `stroke` | `{"color", "width", "cap": "round"\|"butt", "join": "round"\|"miter"}` |
| `parent` | Moves with that part. Drawing order still follows the list |
| `pivot` | The point it turns and scales around. Default: the centre of its shape |
| `offset` | Nudges the part and its children without redrawing |
| `opacity` | 0 to 1. Start hidden parts at 0 |
| `evenOdd` | `true` cuts holes where a path overlaps itself |
| `clip` | Shows only what falls inside another part's shape, such as a tongue in a mouth |
| `morphs` | Named alternative shapes. They need the same path commands in the same order as `shape` |
| `limb` | An arm or leg: `{"from": [x, y], "to": "footL", "bend": 1, "slack": 0.05}`. Give the part a `stroke` and no shape. It joins a point on its parent to the pivot of another part and bends by itself |
| `jiggle` | `true`, or `{"stiffness": 180, "damping": 9, "amount": 0.5, "limit": 30}`. Swings when its parent moves. Put the `pivot` at the root of the ear, leaf or tail and the `tip` at its end |
| `bones` | Bends the shape along a list of parts instead of moving it rigidly. Each bone needs a `pivot` and a `tip` |

`rig` tells the verbs which part is which: `root`, `body`, `eyes: [...]`, `feet: [...]` and `shadow`. Fill in `feet`, or `jump` can't level them and `check` can't see them slide.

Set up a standing character like this: `root` with its pivot on the floor, `body` in `root` with its pivot low down, feet in `root` (so they stay planted when the body squashes), face and arms in `body`, legs as limbs in `body` that reach `to` each foot. If a knee or elbow bends the wrong way, flip `bend`.

### Motions

A motion is a list of beats that play one after another. A beat has a verb (`do`), a `pose`, or both.

- `pose`: values to reach, as `"part.property": value`. Properties are `x`, `y` (distance from rest), `rotate` (degrees, clockwise), `scaleX`, `scaleY`, `scale` (1 is rest), `opacity`, and any morph name (0 to 1). Values are measured from rest, not from the previous beat.
- `for`: seconds. `at`: start time, to overlap an earlier beat.
- `ease`: `inOut` (default), `in`, `out`, `sine`, `overshoot`, `linear`, `hold`, a curve `[x1, y1, x2, y2]`, or `{"spring": 2}` for two wobbles.
- `lag`: `{"armL": 0.05}` makes that part trail behind. Small lags of 0.02 to 0.08 on arms, heads and faces remove stiffness.

Beside `beats`, a motion can have:

- `loop`, `duration`: for idles. A loop has to end where it starts.
- `tracks`: raw keys, `{"head.rotate": [[0, 0], [0.4, 12, "out"]]}`.

`settle` moves everything that beats listed above it have moved. To time one part yourself, such as eyes that stay happy into the landing, list its beats after the settle and give them an `at`.

Colors can't move. Put a second part in the new color on top and move its `opacity`.

| Verb | Options (default) | What it does |
|---|---|---|
| `anticipate` | `for` 0.24, `amount` 0.16 | Crouches before a move. Feet stay put |
| `jump` | `for` 0.56, `height` 80, `amount` 0.12 | Pushes off, flies on a true arc, levels the feet, shrinks the shadow. A `pose` with it is reached at the top |
| `squash` | `for` 0.09, `amount` 0.22 | Takes a landing or impact |
| `settle` | `for` 0.55, `times` 1.5 | Brings everything the motion moved back to rest with a wobble. End most reactions with it |
| `hold` | `for` 0.2 | Waits |
| `blink` | `for` 0.17, `amount` 0.92 | Closes and opens `rig.eyes` |
| `breathe` | `for` 2.4, `amount` 0.025, `times` 1 | Swells and relaxes. Loops cleanly |
| `sway` | `for` 2.4, `angle` 3, `times` 1 | Rocks from side to side. Loops cleanly |
| `shake` | `for` 0.45, `angle` 10, `times` 3 | Quick rotation that dies away |

Every verb except `jump`, `settle` and `hold` takes `"part": "name"` to act on something other than `rig`'s part.

### Reacting

- `inputs`: `"trigger"`, or a starting value (`false`, `0`).
- `layers` run at the same time and add up, so keep blinking in its own layer and it carries on through a jump. Each has a `start` state and `states`.
- A state plays a `motion`, moves on to `then` when it ends, and leaves early by `on: {"trigger": "state"}` or `when: [{"input": "happy", "is": true, "to": "smile"}]` (`above` and `below` work for numbers). `on` beside `states` works from any state.
- A motion that has ended holds its last pose until the state changes. A state without a `motion` does nothing but wait.
- `fade`: seconds to blend into a state, 0.14 by default. Interruptions keep their speed, so nothing pops, but a short fade yanks a character out of the air. Use about 0.3 for reactions that can interrupt a jump or a raised arm. It costs nothing when starting from rest.
- `drives` is a list beside `layers`. Each lets a number move a property or morph directly: `{"input": "lookX", "move": "face.x", "from": [-1, 1], "to": [-10, 10], "smooth": 0.2}`. Use it for gazes, moods, progress and gauges. The input is held within `from`. Drives on the same property add up, so when the two halves of a -1 to 1 input differ, write one drive from `[-1, 0]` and one from `[0, 1]`.
- `taps`: which trigger a tap on a part fires. Children count as their parent unless they have their own.

A switch with two resting states, which can be flipped back at any moment, lets `fade` do the travelling. Each motion is just the place to be:

```jsonc
"motions": {
  "on":  { "tracks": { "knob.x": [[0, 50]], "trackOn.opacity": [[0, 1]] } },
  "off": { "tracks": { "knob.x": [[0, 0]], "trackOn.opacity": [[0, 0]] } }
},
"layers": { "switch": { "start": "off", "states": {
  "off": { "motion": "off", "fade": 0.22, "on": { "tap": "on" } },
  "on":  { "motion": "on", "fade": 0.22, "on": { "tap": "off" } }
} } }
```

## What good motion looks like

- **Wind up, act, recover.** A reaction needs all three. Give the wind-up about 0.2s, the action less than you expect, and the recovery the most time.
- **Something always trails.** If every part starts and stops together, it looks mechanical. Add `lag` or `jiggle`.
- **The face acts too.** Change the mouth or eyes on every big reaction.
- **Idles are quiet.** If you notice the idle, halve it. Use `amount` under 0.03 and `angle` under 2.
- **Touch gets an answer at once.** Something must visibly change within 0.1s of a tap.
- **UI is quicker than characters.** 0.15 to 0.4s, with little or no overshoot.

Read a filmstrip in this order: Do the silhouettes read on their own? Do planted feet stay planted? Is the widest gap between frames where the action is? Does it end in the pose it started from? `--trail handL,handR` dots the path of a part's pivot: arcs look alive, straight lines and kinks don't. To follow the end of a one-piece arm, give it a child there with an `id` and a `pivot` and no shape.

## Playing it

Web:

```js
import { mount } from "limber";
const dot = mount(canvas, await (await fetch("dot.compiled.json")).json());
dot.fire("poke");
dot.set("lookX", 0.5);
dot.unmount();
```

SwiftUI:

```swift
import Limber
@State private var dot = LimberPlayer(try! LimberDoc(contentsOf: url))   // url of dot.compiled.json
LimberView(dot)
dot.fire("poke")
```

Both handle taps from `taps` by themselves.
