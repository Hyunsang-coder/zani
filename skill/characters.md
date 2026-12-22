# Characters: people, pets and mascots

A character that uses the usual part names gets a full set of moves for free. You only draw or import it, name its parts, and say `use`.

```jsonc
"use": ["biped"]        // people, robots, anything on two legs
"use": ["pet"]          // cats, dogs, anything that sits on four
```

`limber moves biped` lists what a set brings: motions, inputs, the part names it moves, layers, taps, and what it sends to the app. Look at it before adding your own, or you may end up with two layers that blink. The motions, `inputs`, `layers`, `drives` and `taps` all come along. Anything your character doesn't have is skipped, so start with few parts and add more as you need them. Distances scale to your character's height.

Write a motion, input, tap or state with the same name in your own file to replace the borrowed one, or a drive with the same `input` and `move`. `"taps": { "head": null }` takes a tap away. To adjust a motion, write it out in your character's own sizes with `limber moves biped cheer --fit fox.limber.json`, copy it in, and change what you need. To borrow less, or make the distances smaller than usual: `{ "from": "biped", "only": ["idle", "wave", "blink"], "scale": 0.8 }`. Your own characters can share moves in the same way through a file: `"use": ["./moves.json"]`.

## The usual names

L is the left side **of the picture**. Indenting shows the parent.

```
shadow
root            pivot on the floor, between the feet
  spin          pivot in the middle of the body. Everything turns round it in a somersault
    body        pivot low, near the feet. Squashes and stretches
      hips      pivot at the waist, tip at the bottom of the body
      chest     pivot at the waist, tip at the neck
        armL armR     a hose each, or a part with its pivot at the shoulder
          handL handR
        head    pivot at the neck
          face  eyes, nose, mouth, muzzle: what slides when it looks round
            irises, browL browR, cheeks
          front, fringe     hair or a cap in front, slides sideways a little less than the face
          ears, hairBack    behind, move against it
          earL earR         ears that can turn (pet)
      tail      a hose. It sways by itself, wags at a greeting and droops in tears
    footL footR   under spin, not body, so they stay planted
```

You need `root`, `body` and `head`. The rest is optional, and missing links can be skipped: with no `hips` and `chest`, put `head` straight into `body`. The torso drawing itself can be a part with `"bones": ["hips", "chest"]`, so that it bends at the waist.

Effects are optional too, and start with `"opacity": 0`: `dustL/R` at the feet, `star1` to `star3`, `sweat1L/R` and `sweat2L/R`, and for pets `zee1` to `zee3`, `bubble`, `lick`.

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
  "lids": { "open": [], "shut": ["lids"] },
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
- A child of a hose, such as a hand, hangs on its end. To hang something further up, name the joint: `"parent": "armL:2"`. There are 4, counted from the root, or as many as `joints` says.
- `soft` and `bend` in `hose` gather the curl into an elbow: `"soft": 0.4, "bend": 0.5`.
- With `twin`, a positive value does the mirrored thing on the other side only if you write `arm*`. `armR.rotate` alone is plain degrees, clockwise.

## Starting from an SVG

1. `limber art art.svg --for biped` (or `pet`) lists what is missing. If you can, have it fixed in the art: [art.md](art.md) says how to ask. Then `limber import art.svg`, film it with `--rest`, and compare it with the original.
2. Work out what every part is. Fill one in a loud color and film it if you can't tell. Rename the parts to the usual names.
3. Look for what has to move on its own but is drawn as one shape. An SVG path with several `M…Z` pieces is easily split into several parts. An arm that is one outline with the body isn't: cut it where the clothes or the outline hide the seam, and leave some overlap under the part in front.
4. Add the shapeless parts from the tree above, set `parent` and `pivot`, and film the borrowed `idle` before going on. Fix the joints that come apart while the motion is small.
5. Arms drawn as plain tubes are best redrawn as a hose along their middle line. A detailed arm or a bushy tail can stay the shape it was drawn as: put a part with only a `hose` along its middle, and give the shape `"bones": ["tail"]`, the name of that part. The fox in [examples/fox](../examples/fox) does this.
6. Add the faces it lacks, in the style that is there.

## What makes it good

- **Room to move.** A jump needs about half the character's height above its head. `limber art` says how to change the `viewBox` before importing.
- **Arms go behind the body** in a front view: earlier in the list than the torso. Then no shoulder line crosses the chest when they move. Only an arm that crosses the body, to clap or hold something, belongs in front.
- **Raised arms disappear behind a big head.** Borrowed moves allow for how far your arms stand out, not for how wide the head is. If a hand hides, print the motion, lower the arm's `rotate` and `curl`, and add some `stretch`.
- **Head and body share one point of view.** A front view shows expressions best. For walking across the screen, turn the head and body together.
- **Simple drawings move better.** Fewer parts, big head, clear outline. Leave out folds and props that tie the arms down.
- **Animals move like animals.** A cat kneads, stretches and flicks its tail. It doesn't wave or dance.
- **Two arms never do the same thing at the same moment.** Give one a lag of about 0.1s, or bend it differently.
