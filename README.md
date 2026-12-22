# Limber

Character animation that AI agents can write, see and fix. One readable file plays live, and identically, on the web and in iOS and macOS apps.

![Gami, a persimmon, crouching, jumping and landing](examples/gami/hop.png)

Agents are good at writing files and bad at feeling motion. Limber gives them:

- **Intent instead of keyframes.** `anticipate, jump, squash, settle` becomes real timing: volume-keeping squash, a true ballistic arc, planted feet and a damped recovery.
- **Eyes.** `limber film` draws any moment as a strip of frames that an agent can look at.
- **A critic.** `limber check` plays every motion and every interruption, and reports sudden jumps, sliding feet, overstretched limbs, joints that come apart and loops that don't meet, each with the time and part.
- **A person in the loop.** `limber preview` opens a page to play, scrub, tweak and leave notes on a frame. Changes save to the same file, one value at a time, and agents read the notes with `limber notes`.

It's early: version 0.0.1, not published to npm yet, and the format may still change.

## Try it

You need Node 22.18 or later.

```sh
npm install
npm run build
npm link                                    # puts `limber` on your path
limber preview examples/gami/gami.limber.json
```

Then give your agent the skill in [skill/SKILL.md](skill/SKILL.md). It holds the workflow, the whole format and what good motion looks like. For Claude Code:

```sh
mkdir -p ~/.claude/skills && ln -s "$PWD/skill" ~/.claude/skills/limber
```

## Commands

| Command | |
|---|---|
| `limber import art.svg` | Turns an SVG into named parts |
| `limber check file` | Validates, then plays everything looking for mistakes |
| `limber film file --motion hop` | Draws frames into one PNG |
| `limber film file --play "0.3:poke,1:lookX=0.8"` | The same, live, with triggers and inputs |
| `limber preview file` | Opens the page for people |
| `limber notes file` | Lists their notes |
| `limber build file` | Compiles for the players |
| `limber verbs` | Lists the motion verbs |

## Playing it

Web, on a canvas:

```js
import { mount } from "limber";

const gami = mount(canvas, await (await fetch("gami.compiled.json")).json());
gami.fire("poke");
gami.set("lookX", 0.5);
```

SwiftUI, on iOS 16 and macOS 13 or later. Add this folder as a Swift package:

```swift
import Limber

@State private var gami = LimberPlayer(try! LimberDoc(contentsOf: url))

LimberView(gami)          // handles taps by itself
gami.fire("poke")
```

[examples/web](examples/web/index.html) and [examples/ios](examples/ios/Sources/GamiExample.swift) play the same `gami.compiled.json`.

## How it works

`compile` turns the source file into a smaller JSON document: parts, motion tracks, state machine. The two players are separate implementations of the same rules, in [src/player.ts](src/player.ts) and [Player.swift](swift/Sources/Limber/Player.swift). Both advance in fixed steps of 1/120 of a second, so the result doesn't depend on the frame rate.

They are kept in step by shared fixtures. `npm run fixtures` records what the web player does, and `swift test` checks that the Swift player puts every outline in the same place and draws the same picture. Change one player and you have to change the other.

```sh
npm test
npm run typecheck
swift test
```

## Not here yet

Rigging PNG art, a drawing editor, Android, video export, animated colors and live text.

## License

[MIT](LICENSE)
