# Characters: people, pets and mascots

A character that uses the usual part names gets a full set of moves for free. You only draw or import it, name its parts, and say `use`.

```jsonc
"use": ["biped"]        // people, robots, anything on two legs
"use": ["pet"]          // cats, dogs, anything that sits on four, from the front
"use": ["side"]         // people seen from the side, who walk and run
"use": ["quadruped"]    // animals on four legs seen from the side, who walk, run and sit down
```

`zani moves biped` lists what a set brings: motions, inputs, the part names it moves, layers, taps, and what it sends to the app. Look at it before adding your own, or you may end up with two layers that blink. `zani moves biped body` shows a layer with its states and their fades, and `zani moves biped drives` what the inputs move, with the numbers. The motions, `inputs`, `layers`, `drives` and `taps` all come along. Anything your character doesn't have is skipped, so start with few parts and add more as you need them. Distances scale to your character's height.

With `biped`, fire `hello`, `cheer`, `surprise`, `nod` for yes or a right answer, `shake` for no or try again, and `show` to point out what is on the left of the picture. Turn on `talking` while a line plays and `thinking` while the app is busy.

Write a motion, input, tap or state with the same name in your own file to replace the borrowed one, or a drive with the same `input` and `move`. `"taps": { "head": null }` takes a tap away. People and pets cheer when they are tapped; to have them wave instead, wherever the tap lands: `"taps": { "root": "hello", "head": null, "handL": null }`. To adjust a motion, write it out in your character's own sizes with `zani moves biped cheer --fit fox.motion.json`, copy it in, and change what you need. To borrow less, or make the distances smaller than usual: `{ "from": "biped", "only": ["idle", "wave", "blink"], "scale": 0.8 }`. Your own characters can share moves in the same way through a file: `"use": ["./moves.json"]`.

**Choose a style.** `"style": "natural"` or `"style": "bouncy"`, beside `use`. `zani rig` writes `natural`, or what you say with `--style`.

- `natural` is for people and animals. Arms bend at an elbow and never get longer, the body is hardly squashed, and what isn't needed for a move keeps still. People cheer with a small hop and are surprised with a small start. If their arms are drawn over the body, they fold their hands on the chest for it; `zani` sees that by the order of the parts.
- `bouncy` is for what has no bones: a slime, a drop, a fruit with a face, a toy. It squashes, stretches and swings.

Don't give a person `bouncy` arms: they look like rubber hoses. Without a style, moves come the way they were written, which is bouncier still. `pet` and `biped` have styles, `side` and `quadruped` don't need one. In moves of your own keep to the same: no `stretch` on the arm of a person, and `body.scaleY` between 0.94 and 1.04.

## The usual names

L is the left side **of the picture**. Indenting shows the parent.

```
shadow
root            pivot on the floor, between the feet
  spin          pivot in the middle of the body. Everything shakes round it when a pet is startled
    body        pivot low, near the feet. Squashes and stretches
      hips      pivot at the waist, tip at the bottom of the body
      chest     pivot at the waist, tip at the neck
        armL armR     a hose each, or a part with its pivot at the shoulder
          handL handR
        head    pivot at the neck
          face  eyes, nose, mouth, muzzle
            irises, browL browR, cheeks
          front, fringe     hair or a cap in front
          ears, hairBack    behind
          earL earR         ears that can turn (pet)
      tail      a hose. It sways by itself, wags at a greeting and droops in tears
    footL footR   under spin, not body, so they stay planted
```

You need `root`, `body` and `head`. The rest is optional, and missing links can be skipped: with no `hips` and `chest`, put `head` straight into `body`. The torso drawing itself can be a part with `"bones": ["hips", "chest"]`, so that it bends at the waist.

**Shoulders and hips give.** An arm drawn over the body turns round its shoulder like a wheel, with `"bones": ["armL", "armL:end"]`. The top of one behind the body stays with the chest by half, `{"chest": 0.5, "armL": 1, "armL:end": 1}`, so that it bends out from under it. `zani rig` sees which it is. It also lets a skirt or a coat go along with the legs under it by a third, `{"hips": 1, "chest": 1, "legL:upper": 0.3, "legR:upper": 0.3}`. Without numbers a shape follows whichever bone is nearest. Change a number if a shoulder tears (more `chest`), a coat is dragged about (less `legL:upper`) or a leg comes out of a skirt that doesn't move (more). Legs too short for a knee, or in a skirt, hang on `thighL` instead: `thighL:upper`. `armL:1`, `armL:2` and so on are the joints of an arm from the shoulder down, and `armL:end` is the wrist, which holds a sleeve on the hand when the arm stretches.

Effects are optional too, and start with `"opacity": 0`: `dustL/R` at the feet, `sweat1L/R` and `sweat2L/R`, and for pets `zee1` to `zee3`, `bubble`, `lick`.

## Looking round

A character seen from the front turns its head with `lookX` and `lookY`, from -1 to 1: to the right and down are above 0. The app sets them, to follow a finger or to look at the next card, and the borrowed moves use the same. `zani rig` writes what it takes:

```jsonc
{ "id": "head", "parent": "chest", "pivot": [400, 612], "turn": { "ball": [400, 398, 204, 212], "skull": "skull" } },
{ "id": "nose", "parent": "face", "depth": 1.3, … },
{ "id": "hairBack", "parent": "head", "depth": -0.2, … }
```

The face lies on a ball, [cx, cy, rx, ry]: from the chin to the crown, without ears that stand up. Its middle goes furthest and its edge stays, so the eye on the far side gets narrower, and the outline of the `skull` changes a little. How far each part goes is its `depth`:

- 1, if you say nothing: it lies on the face. Eyes, mouth, cheeks, a fringe.
- 1.2 to 1.5: it stands out. A nose, a muzzle, the peak of a cap.
- -0.1 to -0.3: it is behind and goes the other way. Hair at the back, ears. Give `hairBack` 0 if the outline of the hair shows a step where it meets the fringe. A bun or a topknot takes -0.4, so that it sinks behind the crown as the head looks up.

`"stiff": true` keeps the shape of something that isn't soft, such as glasses: the rims stay round, and only what goes on to the ears bends. A small thing on the hair, such as a clip, keeps straight with a `depth` of about 0.4 on its group.

What is inside a part has the same depth, unless it says so itself. In motions, `head.turnX` and `head.turnY` turn the head like any other property: `"pose": { "head.turnX": -0.6, "head.rotate": -4 }`. If the pupils are a part called `irises`, they run ahead of the head, which makes a look convincing. `by`, in `turn`, is how far the middle of the face goes, `[x, y]` in the units of the canvas, such as `[30, 28]`: a quarter of the ball if you leave it out. `zani rig` writes about a sixth, which keeps the far eye on the face. If the far eye slides off the face, make `by` smaller, and with it what the `irises` add: `{ "input": "lookX", "move": "irises.x", "from": [-1, 1], "to": [-5, 5], "smooth": 0.06 }` among your own `drives`.

It is a glance, not a profile: past 1.5 the far eye gets too thin. See all nine directions in one picture, with `--crop` on the head:

```sh
zani film priya.motion.json --from 0.95 --to 8.95 --frames 9 --play "0:lookX=-1,0:lookY=-1,1:lookX=0,2:lookX=1,3:lookX=-1,3:lookY=0,4:lookX=0,5:lookX=1,6:lookX=-1,6:lookY=1,7:lookX=0,8:lookX=1"
```

If something comes off the face, it is in the wrong group or needs a `depth`; if the ears go along with the face, theirs is not below 0. To give this to a character that was rigged before, add the `turn` and the depths. Its borrowed moves then turn the head instead of sliding the `face`.

## Faces that change: looks

A face doesn't bend from a smile into a shout; it is swapped. `looks` lists drawings that take turns. The first is the one at rest.

```jsonc
"looks": {
  "face": {
    "calm": ["awake", "smile"],
    "laugh": ["awake", "grin"],
    "happy": ["joy", "grin"],                                         // eyes closed in arcs
    "shocked": { "show": ["eyesWide", "gasp"], "pose": { "brow*.y": -14 } },
    "sad": ["wince", "wail", "tears"]
  },
  "lids": { "open": ["eyeL", "eyeR"], "shut": ["lids"] },            // or the squashed eye shows above the lid
  "hand*": { "rest": ["fist*"], "open": ["palm*"] }
}
```

A motion or a beat picks one: `"look": { "face": "laugh", "handL": "open" }`. It stays on until another beat or motion changes it, and a motion that names none wears the first. The names borrowed moves ask for:

| Group | Looks |
|---|---|
| `face` | `calm`, `happy`, `laugh`, `shocked`, `scared`, `sad`. Pets also use `content`, `curious`, `thinking`, `sleepy`, `yawn`, `asleep` |
| `lids` | `open`, `shut` for blinking |
| `hand*` | `rest`, `open` |
| `mouth` | `rest`, `talk`. Swaps while the `talking` input is on. The mouth it shows is a part called `talk` |
| `fur` | `smooth`, `puffed` (pet) |

A look you leave out falls back to the one at rest. `calm`, `happy`, `shocked` and `sad` are worth drawing first. Make `lids` a child of the open eyes, or a blink draws closed eyes over a face that has them closed already. Parts called `eyesWide`, `gasp`, `wail`, `tears`, `talk` and `yawn` also move while they show, each around its own pivot.

## Arms and tails that bend: hose

```jsonc
{ "id": "armL", "parent": "chest", "mirror": "twin",
  "hose": { "path": "M446 702L403 833" },                 // the middle line, from shoulder to wrist
  "shape": { "along": "armL", "width": [32, 28] },        // a tube round it
  "fill": "$skin", "stroke": { "color": "$line", "width": 7 }, "jiggle": true },
{ "id": "sleeveL", "parent": "chest", "mirror": "twin",
  "shape": { "along": "armL", "span": [0, 0.5], "width": [40, 44] }, "fill": "$shirt" },
{ "id": "handL", "parent": "armL", "mirror": "twin" }    // hangs on the end of the hose and turns there
```

- Move it with `armL.rotate` (the whole arm, from the shoulder), `armL.curl` (degrees it bends along its length) and `armL.stretch` (0.2 is 20% longer).
- Whatever sits on it uses `{"along": "armL"}` as its shape, with `span` for the stretch it covers and `width` for a tube, or without `width` for a line. `ends` rounds each end (0 straight, 1 half circle), and `"open": true` leaves the outline open at the root so that no line cuts the shoulder.
- A child of a hose, such as a hand, hangs on its end. To hang something further up, name the joint: `"parent": "armL:2"`. There are 4, counted from the root, or as many as `joints` says: `zani rig` gives arms and tails 8, so that an elbow bends round. A cuff, a bracelet or a sleeve is best bound to the arm instead, with `"bones": ["armL"]` or as a tube with `"ends": [0, 0]`: its straight edges stay straight, and it goes along when the arm gets longer.
- `"shoulder": [[452, 801], [433, 882]]` in `hose` keeps the outline of a sleeve on the body at two points, beside the neck and in the armpit, however far the arm turns. The shape needs the hose in its `bones`. See [the shoulder](art.md#the-shoulder).
- `soft` and `bend` in `hose` gather the curl into an elbow: `"soft": 0.4, "bend": 0.5`.
- With `twin`, a positive value does the mirrored thing on the other side only if you write `arm*`. `armR.rotate` alone is plain degrees, clockwise.

## From the side

A character that goes somewhere is seen from the side, facing right. The app flips the picture for the way back. Its arms and legs are `near` and `far` instead of L and R: `nearArm`, `farHand`, `nearLeg`, `farFoot`. Everything else has the usual name. `zani rig art.svg --for side` gives it a knee in each leg, whatever the leg looks like, and `"use": ["side"]`: `idle`, `walk`, `run`, `cheer`, `speak` and `blink`, with the inputs `walking`, `running`, `talking`, `cheer` and `halt`.

It walks in its place, and something has to go past it:

- `zani check` says how far the ground goes back in each round, and the feet stay on it at exactly that speed. 352 units every 0.96s is 367 a second, in the units of the canvas.
- **It crosses the app's screen**: the app moves the whole view by that much, and sets `walking` to `false` a little before it gets there.
- **The scenery goes past**: give the ground `{"do": "drift", "part": "ground", "angle": 180, "distance": 352, "for": 0.96}`. The ground has to repeat after that distance, or after a half or a third of it. You can also choose the distance, and tell both: `{"do": "walk", "distance": 360}`. Hills further away go more slowly, in layers of their own. When the character stops, [so does the ground](#setting-off-and-coming-to-a-stand).
- A longer `distance` makes longer steps, a longer `for` slower ones. For a gait of your own, copy the motion with `zani moves side walk --fit courier.motion.json`: the arms are poses beside the verb, `chest.rotate` leans into it, and `head.rotate` keeps the eyes level.
- `zani rig` lets a bag drawn in front of the body swing from its top. Anything else that should swing needs `jiggle`, or a pivot at the strap and a track that goes back and forth once in each step.
- Raised arms lie over a face seen from the side. Send them forwards and up in front of it, not straight up.

### Setting off and coming to a stand

When `walking` or `running` turns `true`, it goes through `start` or `dash`: one foot swings forward, the other pushes off from where it stood, and the ground gets up to speed evenly. When the input turns `false`, it goes on until the next foot comes down, which takes half a second at most. Then it takes its last step, or two from a run, and stands: `stopNear`, `stopFar` and so on, by the foot that came down. The ground has to go along with all that, or the feet slip. `zani check` says how far it goes each time, and for how long:

- **The scenery goes past**: let it go by the state of the walker instead of the inputs. One motion does it all, in one state for each pace, with the time that `check` gives as its `fade`. For a walk of 352 units in 0.96s and a run of 537 in 0.6s, which is 2.44 times as fast:

  ```jsonc
  "street": {
    "start": "still",
    "when": [
      { "input": "body.idle", "is": true, "to": "still" },
      { "input": "body.start", "is": true, "to": "walk" }, { "input": "body.walk", "is": true, "to": "walk" },
      { "input": "body.dash", "is": true, "to": "run" }, { "input": "body.run", "is": true, "to": "run" },
      { "input": "body.stopNear", "is": true, "to": "stop" }, { "input": "body.stopFar", "is": true, "to": "stop" },
      { "input": "body.brakeNear", "is": true, "to": "brake" }, { "input": "body.brakeFar", "is": true, "to": "brake" }
    ],
    "states": {
      "still": { "motion": "street", "speed": 0, "fade": 0.05 },
      "walk": { "motion": "street", "fade": 0.47 }, "run": { "motion": "street", "speed": 2.44, "fade": 0.43 },
      "stop": { "motion": "street", "speed": 0, "fade": 0.48 }, "brake": { "motion": "street", "speed": 0, "fade": 0.6 }
    }
  }
  ```

  An animal has one `brake` instead of two. Hills in a layer of their own have the same states with another motion.
- **It crosses the app's screen**: the app hears `start` when the first step begins, and `stop` when the last one does. From then on it brings the view up to speed, or down to 0, evenly over that time.
- **It has to stop at once**: set `walking` to `false` and fire `halt`.
- **A walk of your own** called `walk`, with another `for` or `distance`, sets off and stops just as well: the steps are worked out from it. For one with another name, write `{"do": "start", "before": "stroll", "send": "start"}` and `{"do": "stop", "after": "stroll", "foot": "nearFoot", "send": "stop"}`, with a state for each foot that it can stop on. `"at": "nearFoot"` in the condition waits for that foot:

  ```jsonc
  "idle": { "motion": "idle", "when": [{ "input": "strolling", "is": true, "to": "start" }] },
  "start": { "motion": "start", "then": "stroll" },
  "stroll": { "motion": "stroll", "when": [
    { "input": "strolling", "is": false, "at": "nearFoot", "to": "stopNear" },
    { "input": "strolling", "is": false, "at": "farFoot", "to": "stopFar" }
  ] }
  ```

  What the arms do at the beginning of the walk goes into the same beat as the `start`, as its `pose`. They get there just in time.

[examples/courier](../examples/courier) is `courier.svg` as it was drawn, and `courier.motion.json` just as `zani rig` wrote it.

## Sitting, facing you

A cat or a dog that sits looks at you like a mascot on two legs, but its arms are its front legs. `zani rig art.svg --for pet` takes `torso`, `tail`, `footL` `footR` (the hind paws), `armL` `armR` with `handL` `handR` (the front ones) and `head`, and gives it `"use": ["pet"]`. The front legs come before `head` in the order: lying down, it tucks them in under its chin. Only the paws, `handL` and `handR`, show in front of the head, at the mouth or the chin; `zani rig` sees to that. It also writes the left leg a second time, in front of the head. `"look": { "armL": "front" }` shows that one, for a paw that goes up over the face, and `"behind"` the usual one. Change over while the leg is still folded up on the chest. Front legs bend in one long curve (`"soft": 1`): short, thick legs with an elbow look like the arms of a person. In a motion of your own, lift them with `rotate`, and keep `curl` small. Don't swing a long leg round: fold it up in front of the body first (`"armL.stretch": -0.7`), turn it while it is short, then let it reach out, and the same on the way down. Let the paw go on in the direction of the leg: with a `handL.rotate` far from 0 it looks like a broken wrist. `groom` in `moves/pet.json` shows the timing. Look at the way up and down in small steps, not only at the pose.

| Input | What it does | Good for |
|---|---|---|
| `cheer`, `surprise` (triggers) | Hops with its paws tucked in. Flinches. It has no wave: a front leg is made to stand on, and looks wrong held up beside the head. To say hello, use `cheer` or `nod` | Arriving, a right answer, news |
| `nod`, `shake` (triggers) | Says yes or no | Agreeing, trying again. `nod` also when somebody begins to speak while it listens |
| `yawn`, `groom`, `pet` (triggers) | Yawns and stretches, washes its face, enjoys being stroked | Waiting, a tap on the character |
| `talking`, `listening`, `thinking` | As long as they are on | A conversation |
| `loafing` | Lies down and sleeps until it is `false` | Nobody has done anything for half a minute: fire `yawn`, and set this at the same time |
| `kneading`, `crying`, `panicking` | As long as they are on | |

## On four legs

A dog, a cat, a horse or a fox from the side, facing right. `zani rig art.svg --for quadruped` takes eight pieces, `foreNearLeg`, `foreNearPaw`, `foreFarLeg`, `foreFarPaw` and the same with `hind`, beside `torso`, `head`, `neck`, `tail` and `ear`, and gives it `"use": ["quadruped"]`:

| Input | What it does |
|---|---|
| `walking`, `running` | Walks and gallops. An animal on short legs trots instead of walking, with the two legs across from each other going together: `zani rig` gives it a `"walk"` of its own, one line in `"motions"`. Take that line out for a slow walk, one foot after the other, or put it into the file of an animal on longer legs to make that one trot. All that is said [above](#from-the-side) about the ground and about [setting off and coming to a stand](#setting-off-and-coming-to-a-stand) holds here too, `halt` included, and `zani check` says how fast it goes |
| `sitting` | Sits down, and gets up again by itself before it walks or runs |
| `wagging` | Wags its tail, whatever else it does |
| `cheer` (trigger) | Jumps for joy, or throws up its head if it is sitting |
| `talking`, `lookY` | Moves the mouth, if there is a `talk`. Looks up (-1) and down (1) |

The joints depend on the drawing. A short, thick leg has none: it swings from the body and stretches down to the paw. A longer one has a knee. If a long hind leg stands out to the back below its middle, it has a heel there as well, high above the paw; `zani rig` says so when it finds none. The bones that `zani rig` writes are called `hindNearBones` (from the body down) and `hindNearHeel` (from the paw up to the heel). Move the paws and the rest follows: `"hindNearPaw.x"`, `"hindNearHeel.rotate"`.

`sit` stands in the character's own file, because how far it leans depends on how it is built. Change it there: `hips.rotate` and `body.rotate` for how upright it is, `body.y` if the rump is above the ground or below it. The four numbers for `body` and `hips` hold each other in place, with the shoulder over the front legs and the rump on the ground, so change them in small steps. The tail goes its own way.

`wag` is a dog's. A cat sways the tip instead. Write a motion with the name `wag` in the character's file, and it takes the place of the borrowed one: `"tail.rotate"` slowly to and fro, and `"tail.curl"` a quarter of a round behind.

[examples/biscuit](../examples/biscuit) is `biscuit.svg` as it was drawn, and `biscuit.motion.json` just as `zani rig` wrote it.

## Starting from an SVG

1. `zani art art.svg --for biped` (or `pet`, `side` or `quadruped`) lists what is missing. If you can, have it fixed in the art: [art.md](art.md) says how to ask.
2. `zani rig art.svg --for biped` works out the joints: pivots, a hose down the middle of each arm and the tail, legs, the parts from the tree above, faces, blinking, and room on the canvas for the highest jump. It needs a `torso` and a `head`, and uses `armL`, `handL`, `legL`, `footL`, `earL`, their R sides, `tail`, `shadow`, and the faces inside the head if they are there. The result can make every borrowed move. It prints what it had to guess.
3. If the pieces have no names, `zani import art.svg` first. Fill a part in a loud color and film it if you can't tell what it is. Rename the parts, give the pieces of an arm one parent called `armL`, and run `zani rig` on the `.motion.json` file.
4. Look for what has to move on its own but is drawn as one shape. An SVG path with several `M…Z` pieces is easily split into several parts. An arm that is one outline with the body isn't: cut it where the clothes or the outline hide the seam, and leave some overlap under the part in front. Do this before rigging.
5. Film every motion and put right what looks wrong. Usually that is a `pivot`, or the `path` of a hose. An arm drawn as a plain tube bends best when it is redrawn as a tube round its hose; a detailed one keeps its shape and follows the hose through `"bones": ["armL"]`.
6. Add the faces it lacks, in the style that is there.

[examples/cat](../examples/cat) shows both ends: `cat.svg` as it was drawn, and `cat.motion.json` just as `zani rig` wrote it.

## What makes it good

- **Room to move.** A jump needs about half the character's height above its head. `zani art` says how to change the `viewBox` before importing.
- **Arms go over the body** in a front view, between the torso and the head, with [no line across the shoulder](art.md#the-shoulder).
- **Raised arms disappear behind a big head.** Borrowed moves allow for how far your arms stand out and how wide the head is. In moves of your own, or if a hand hides all the same, lower the arm's `rotate` and `curl`, and add some `stretch`.
- **Head and body share one point of view.** A front view shows expressions best. For walking across the screen, draw it [from the side](#from-the-side).
- **Simple drawings move better.** Fewer parts, big head, clear outline. Leave out folds and props that tie the arms down.
- **Animals move like animals.** A cat kneads, stretches and flicks its tail. It doesn't wave or cheer with its paws.
- **Two arms never do the same thing at the same moment.** Give one a lag of about 0.1s, or bend it differently.
