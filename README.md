# Motion Engine

Rigging and animation for the graphics inside apps, made for AI agents to write, see and fix: mascots and characters, toggles, loaders, success checks, progress rings. One readable file plays live, and identically, on the web and in iOS and macOS apps.

![Gami, a persimmon, crouching, jumping and landing](examples/gami/hop.png)

Agents are good at writing files and bad at feeling motion. Motion Engine gives them:

- **Intent instead of keyframes.** `anticipate, jump, squash, settle` becomes real timing: volume-keeping squash, a true ballistic arc, planted feet and a damped recovery.
- **Moves to borrow.** Name a character's parts the usual way, say `"use": ["biped"]` or `["pet"]`, and it can idle, wave, cheer, somersault, dance, talk, cry and look around. Characters share moves through a file of your own in the same way.
- **Eyes.** `motion-engine film` draws any moment as a strip of frames that an agent can look at.
- **A critic.** `motion-engine check` plays every motion and every interruption, and reports sudden jumps, sliding feet, overstretched limbs, joints that come apart, loops that don't meet, leaps without a wind-up and arms that move as one, each with the time and part.
- **A person in the loop.** `motion-engine preview` opens a page to play, scrub, tweak and leave notes on a frame. Changes save to the same file, one value at a time, and agents read the notes with `motion-engine notes`.

It's early: version 0.0.1, not published to npm yet, and the format may still change.

## Try it

You need Node 22.18 or later.

```sh
npm install
npm run build
npm link                                    # puts `motion-engine` on your path
motion-engine preview examples/gami/gami.motion.json
```

Then give your agent the skill in [skill/SKILL.md](skill/SKILL.md). It holds the workflow, the whole format and what good motion looks like. [skill/characters.md](skill/characters.md) covers people and animals. For Claude Code:

```sh
mkdir -p ~/.claude/skills && ln -s "$PWD/skill" ~/.claude/skills/motion-engine
```

## Commands

| Command | |
|---|---|
| `motion-engine art art.svg --for biped` | Says what in a drawing will get in the way of moving it |
| `motion-engine import art.svg` | Turns an SVG into named parts |
| `motion-engine rig art.svg --for biped` | Gives a drawing whose pieces are named its joints, so that it can move at once |
| `motion-engine check file` | Validates, then plays everything looking for mistakes |
| `motion-engine film file --motion hop` | Draws frames into one PNG |
| `motion-engine film file --play "0.3:poke,1:lookX=0.8"` | The same, live, with triggers and inputs |
| `motion-engine preview file` | Opens the page for people |
| `motion-engine notes file` | Lists their notes |
| `motion-engine build file` | Compiles for the players |
| `motion-engine verbs` | Lists the motion verbs |
| `motion-engine moves` | Lists the moves a character can borrow |

## Playing it

Web, on a canvas:

```js
import { mount } from "motion-engine";

const gami = mount(canvas, await (await fetch("gami.compiled.json")).json());
gami.fire("poke");
gami.set("lookX", 0.5);
```

A motion can tell the app when something happens, to time a sound or a haptic by: `mount(canvas, doc, { onEvent: (name) => … })`, or `gami.onEvent` in Swift. Both players follow the device's reduced motion setting.

SwiftUI, on iOS 16 and macOS 13 or later. Add this folder as a Swift package:

```swift
import MotionEngine

@State private var gami = MotionEnginePlayer(try! MotionEngineDoc(contentsOf: url))

MotionEngineView(gami)          // handles taps by itself
gami.fire("poke")
```

[examples/web](examples/web/index.html) and [examples/ios](examples/ios/Sources/GamiExample.swift) play the same `gami.compiled.json`. [examples/fox](examples/fox) is a character that borrows its moves: `fox.svg` as it was drawn, and `fox.motion.json` just as `motion-engine rig` made it. [examples/ui](examples/ui) has a toggle, a star rating, typing dots, a loader that ends in success or failure, a progress ring, and a paper plane that flies a loop.

## How it works

The moves to borrow are ordinary source files, in [moves](moves). `compile` merges them in and turns the source file into a smaller JSON document: parts, motion tracks, state machine. The two players are separate implementations of the same rules, in [src/player.ts](src/player.ts) and [Player.swift](swift/Sources/MotionEngine/Player.swift). Both advance in fixed steps of 1/120 of a second, so the result doesn't depend on the frame rate.

They are kept in step by shared fixtures. `npm run fixtures` records what the web player does, and `swift test` checks that the Swift player puts every outline in the same place and draws the same picture. Change one player and you have to change the other.

```sh
npm test
npm run typecheck
swift test
```

## What it leaves out

Drawing. Make the art in Figma or any other tool, or have an agent write the SVG, and import it. How good a character looks, and how far it can move, depends on that drawing: [skill/art.md](skill/art.md) is a page to hand to whoever makes it. Text belongs to the app, which can put it over the animation and keep it translated and accessible.

Not here yet: rigging PNG art, Android and video export.

## License

[MIT](LICENSE)
