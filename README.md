# Zani

Rigging and animation for the graphics inside apps, made for AI agents to write, see and fix: mascots and characters, toggles, loaders, success checks, progress rings. One readable file plays live, and identically, on the web and in iOS and macOS apps.

![Gami, a persimmon, crouching, jumping and landing](examples/gami/hop.png)

Agents are good at writing files and bad at feeling motion. Zani gives them:

- **Intent instead of keyframes.** `anticipate, jump, squash, settle` becomes real timing: volume-keeping squash, a true ballistic arc, planted feet and a damped recovery.
- **Moves to borrow.** Name a character's parts the usual way, say `"use": ["biped"]` or `["pet"]`, and it can idle, wave, cheer, nod, shake its head, think, talk and cry, and turn its head to look around. Seen from the side, `["side"]`, it walks and runs, and an animal on four legs, `["quadruped"]`, sits down and wags its tail as well. Characters share moves through a file of your own in the same way.
- **Eyes.** `zani film` draws any moment as a strip of frames that an agent can look at.
- **A critic.** `zani check` plays every motion and every interruption, and reports sudden jumps, sliding feet, overstretched limbs, joints that come apart, loops that don't meet, leaps without a wind-up and arms that move as one, each with the time and part.
- **A person in the loop.** `zani preview` opens a page to play, scrub, tweak and leave notes on a frame. "Joints" shows the drawing at rest beside the motion, to drag a shoulder, hip or pivot that `zani rig` guessed wrong. Changes save to the same file, one value at a time, and agents read the notes with `zani notes`.

It's early: version 0.0.1, and the format may still change.

## Try it

You need Node 22.18 or later.

```sh
npm install zani
npx zani preview node_modules/zani/examples/cat/cat.motion.json
```

Then give your agent the skill in [skill/SKILL.md](skill/SKILL.md). It holds the workflow, the whole format and what good motion looks like. [skill/characters.md](skill/characters.md) covers people and animals, and [skill/art.md](skill/art.md) how to draw things that can move. For Claude Code:

```sh
mkdir -p ~/.claude/skills && ln -s "$PWD/node_modules/zani/skill" ~/.claude/skills/zani
```

To work on Zani itself, clone this repository:

```sh
npm install
npm run build
npm link                                    # puts `zani` on your path
zani preview examples/gami/gami.motion.json
```

Without `npm link`, write `node dist/cli.js` instead of `zani`.

## Commands

| Command | |
|---|---|
| `zani art art.svg --for biped` | Says what in a drawing will get in the way of moving it |
| `zani import art.svg` | Turns an SVG into named parts. `--into file` puts a new version of a drawing into a file that is rigged already |
| `zani rig art.svg --for biped` | Gives a drawing whose pieces are named its joints, so that it can move at once. `--part child` rigs one group of a larger scene, and `--style bouncy` makes a mascot without bones squash and stretch |
| `zani check file` | Validates, then plays everything looking for mistakes |
| `zani film file --motion hop` | Draws frames into one PNG. Shows what an SVG looks like, too. `--beside picture.png` puts it next to the picture it was drawn after |
| `zani film picture.png` | Lays a grid with coordinates over a picture, to measure by |
| `zani film file --play "0.3:poke,1:lookX=0.8"` | The same, live, with triggers and inputs. `--inputs "unread=5"` opens it with values |
| `zani export file --motion walk -o walk.png` | Packs one motion into a transparent sprite sheet and writes a JSON atlas |
| `zani export file --format lottie --motion walk -o walk.json` | Writes a Lottie file, to play where Zani has no player |
| `zani film file --play "0.5:hello" --to 4 -o hello.mp4` | Plays it into a video. A `.mov` is see-through, for laying over something else. Needs ffmpeg |
| `zani preview file` | Opens the page for people |
| `zani notes file` | Lists their notes |
| `zani build file` | Compiles for the players |
| `zani verbs` | Lists the motion verbs |
| `zani moves` | Lists the moves a character can borrow. `zani moves biped wave` shows one in full, and `zani moves biped body` a layer with its states |

## Sprite sheets

```sh
zani export examples/gami/gami.motion.json --motion hop --fps 30 --width 256 --columns 6 -o hop.png
```

This writes `hop.png` and `hop.atlas.json`. Pick a fresh name for each export. The grid has no labels or gutters. Each frame keeps the full canvas, scaled to the requested width, so the character keeps its position. Unused cells stay transparent.

The atlas names the image and motion, with `fps`, `duration` in seconds, `loop`, `columns`, `rows` and a `frames` array in playback order. Each frame has `x`, `y`, `w`, `h` in pixels from the top left and `time` in seconds. A loop omits the repeated endpoint. A one-shot adds its final pose at exactly `duration` for you to hold.

Defaults are 30 fps, 256 pixels per frame across and a roughly square grid. Choose an integer rate from 1 to 120. Sheets are limited to 16,777,216 pixels and 16,384 pixels per side.

## Lottie

```sh
zani export examples/cat/cat.motion.json --format lottie --motion wave -o wave.json
zani export examples/cat/cat.motion.json --format lottie --play "0.5:hello" --to 4 -o hello.json
```

For Android, Flutter, React Native, or an app that plays Lottie already. The first is one motion by itself, and a loop of it closes. The second is a recording of the live character, with its blinking and all.

What comes out is a recording: it doesn't look around, react to taps or go from one motion to the next smoothly. Words are left out, since Lottie can't use the device's own font, and the command names them. Expect 5 KB for a check mark, and 100 to 800 KB for a character that dances, which zips to about a quarter.

It was compared with Zani's own picture in Skottie, lottie-web and lottie-ios, but not yet on an Android device.

## Playing it

Web, on a canvas:

```js
import { mount } from "zani";

const gami = mount(canvas, await (await fetch("gami.compiled.json")).json());
gami.fire("poke");
gami.set("lookX", 0.5);
```

A motion can tell the app when something happens, to time a sound or a haptic by: `mount(canvas, doc, { onEvent: (name) => … })`, or `gami.onEvent` in Swift. Both players follow the device's reduced motion setting.

SwiftUI, on iOS 16 and macOS 13 or later. Add this folder as a Swift package:

```swift
import Zani

@State private var gami = ZaniPlayer(try! ZaniDoc(contentsOf: url))

ZaniView(gami)          // handles taps by itself
gami.fire("poke")
```

[examples/web](examples/web/index.html) and [examples/ios](examples/ios/Sources/GamiExample.swift) play the same `gami.compiled.json`. [examples/cat](examples/cat) is a character that borrows its moves: `cat.svg` as it was drawn, and `cat.motion.json` just as `zani rig` made it. [examples/priya](examples/priya) is a person with long curly hair and no outlines, drawn after a picture that an image model painted. [examples/courier](examples/courier) does the same from the side, and walks, and [examples/biscuit](examples/biscuit) is a dog that walks, gallops and sits. [examples/gift](examples/gift) is a box that bursts open, and [examples/harbor](examples/harbor) a scene with clouds, waves and a boat. [examples/ui](examples/ui) has a toggle, a star rating, typing dots, a loader that ends in success or failure, a progress ring, a paper plane that flies a loop, a reward whose points roll up, a week of bars that grow to what the app sets, and a bell with an unread badge.

## How it works

The moves to borrow are ordinary source files, in [moves](moves). `compile` merges them in and turns the source file into a smaller JSON document: parts, motion tracks, state machine. The two players are separate implementations of the same rules, in [src/player.ts](src/player.ts) and [Player.swift](swift/Sources/Zani/Player.swift). Both advance in fixed steps of 1/120 of a second, so the result doesn't depend on the frame rate.

They are kept in step by shared fixtures. `npm run fixtures` records what the web player does, and `swift test` checks that the Swift player puts every outline in the same place and draws the same picture. Change one player and you have to change the other.

```sh
npm test
npm run typecheck
swift test
```

## What it leaves out

Drawing. Make the art in Figma or any other tool, or have an agent write the SVG, and import it. How good a character looks, and how far it can move, depends on that drawing: [skill/art.md](skill/art.md) is a page to hand to whoever makes it. It also has the prompts and the pose pictures that turn any picture of a character into one that is easy to rig.

Not here yet: shapes that fit themselves to the width of a text, rigging PNG art, and a player for Android, which gets [Lottie files](#lottie) for now.

## License

[MIT](LICENSE)
