# Preparing a drawing that has to move

For whoever draws the art: a designer, or an image tool that makes SVG. Hand over this page as it is. How good the character looks is decided here. How far it can move is decided by how it is cut up.

Check a drawing at any time with `motion-engine art bear.svg --for biped` (people and anything on two legs) or `--for pet` (animals that sit on four). It says what is missing and why it matters.

## The pose

- Facing the viewer, standing or sitting straight, looking ahead.
- **Head and body share one point of view.** A turned face on a front-on body looks wrong as soon as it moves.
- Arms hang free, a little away from the body, and are long enough for a raised hand to show beside the head. The larger the head, the longer they need to be. Nothing in the hands. Draw a cup or a phone as a part of its own.
- Leave about half the character's height free above it for jumps, and about half its width on each side for arms and somersaults.

## The pieces

Every piece that moves on its own is its own shape or group, with these names. **L is the left of the picture**, not the character's left.

| Name | What | Notes |
|---|---|---|
| `torso` | The body without arms, legs or head | Complete, also where something covers it |
| `head` | Everything on the head | A group: the skull, hair, ears, nose and face |
| `armL` `armR` | Shoulder to wrist | An even tube, slightly bent at most. Smooth arms bend best |
| `handL` `handR` | | Inside the arm's group |
| `legL` `legR` | Hip to ankle | |
| `footL` `footR` | | Flat on the ground |
| `tail`, `earL` `earR` | For animals | |
| `shadow` | On the ground | Apart from the character |

One path must not hold two things. Eyes, legs or ears that a drawing tool has merged into one path need to be separate.

## The joints

Pieces overlap. An arm goes on inside the body, with a round end, about as far as it is wide. The piece in front hides it. **For a front view, put the arms behind the body**, so that no shoulder line crosses the chest when they move. Put one in front only if it has to cross the body, to clap or to hold something. If two pieces only touch, a gap opens as soon as one turns.

```
wrong   body | arm          the arm stops at the edge of the body
right   body (  arm         the arm's round end lies on or under the body
```

When the character has an outline, each piece has its own.

## The faces

A face doesn't bend from one expression into another. It is swapped, so draw each one, in place, on top of the others:

- `calm`: at rest, with `lids` in the same group
- `happy`: eyes closed in arcs, open smile
- `shocked`: wide eyes, open mouth
- `sad`: brows up in the middle, mouth turned down

Each is a group with the eyes, brows and mouth of that expression. Blinking needs `lids`: only the closed eyes, as two curved lines, without brows or mouth. More are welcome, and `motion-engine` can use any name.

Leave them all visible when you export from Figma, which drops hidden layers. Files that do keep hidden layers are fine: they are imported out of sight.

## The style

- Few shapes. A character of 20 to 40 pieces moves better than one of 120. Leave out folds, patterns and textures.
- A big head and big, clear features, so that expressions read when it is small on a phone.
- Flat colors and simple gradients. No blur, masks, blend modes, photos or live text: they can't be imported.
- Exaggerate one or two things that make it this character: a cap, ears, a tail.

## Exporting

- SVG, with layer names as ids. In Figma, tick **Include "id" attribute** in the export settings.
- Presentation attributes rather than CSS classes. In Illustrator, set Styling to **Presentation Attributes** and Object IDs to **Layer Names**.
- Text turned into outlines, if there must be any.

## To give to an image tool

Fill in the first line. Tools that make SVG as text follow this well. Tools that trace a picture usually merge everything into a few shapes, so check what comes out before going on.

```
Draw [a cheerful bear barista in a green apron] as one SVG, viewBox 0 0 1300 1500.
Front view, head and body facing the viewer, standing straight, centered on x = 650, feet at y = 1440, the highest point (ears, hair or hat) at about y = 540, nothing in the hands.
Flat colors, one outline color and width, rounded shapes, big head, at most 50 shapes. No filters, masks, text, CSS or clip paths.
Use groups or shapes with exactly these ids: shadow, tail (if it has one), legL (containing footL), legR (containing footR), torso, armL (containing handL), armR (containing handR), head.
L is the left side of the picture. Order them from back to front: shadow, tail, legs, arms, torso, head. The arms are behind the torso.
Each arm and leg is an even tube with round ends that continues under the torso by about its own width. The arms are long enough for a raised hand to show beside the head. Draw the torso complete, also where it is covered.
Never put two separate things, such as both eyes, into one path.
Inside head, draw the skull, hair, ears and nose, then four groups in the same place: calm, happy, shocked and sad, each with only the eyes, brows and mouth of that expression. Inside calm, add a group called lids with only the closed eyes. Give lids and all but calm display="none".
```
