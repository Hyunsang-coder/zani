# Preparing a drawing that has to move

For whoever draws the art: a designer, an agent that writes SVG, or an image tool. Hand over this page as it is. How good it looks is decided here. How far it can move is decided by how it is cut up.

1. Write down what has to move: "the lid flies open, the bow bounces, stars come out".
2. Read [Every drawing](#every-drawing) and the section for what it is: [an object or icon](#objects-and-icons), [a scene](#scenes), [a character from the front](#characters-from-the-front) or [from the side](#characters-from-the-side), or [an animal on four legs](#animals-on-four-legs). If you were given a picture that looks right but is one flat image, or an SVG with hundreds of nameless shapes, read [A picture that was traced](#a-picture-that-was-traced) first.
3. Draw it, give an image tool one of [the prompts](#to-give-to-an-image-tool), or do [both in turn](#with-an-image-model).
4. Look at it: `zani film gift.svg --width 800 -o gift.png`, and closer with `--crop "x,y,w,h"`. Most first drawings have a proportion that is off. Put that right now.
5. Check it: `zani art gift.svg` says what is missing and why it matters. Add `--for biped` (people and anything on two legs, from the front), `pet` (animals that sit on four), `side` (a character from the side), `quadruped` (an animal on four legs, from the side) or `scene`.

You can go on drawing after it moves: `zani import gift.svg --into gift.motion.json` puts the new version into the file and leaves the rig and the motions alone, as long as the pieces keep their names.

Drawings made with this page: [gift.svg](../examples/gift/gift.svg), [harbor.svg](../examples/harbor/harbor.svg), [courier.svg](../examples/courier/courier.svg), [cat.svg](../examples/cat/cat.svg), [priya.svg](../examples/priya/priya.svg) and [biscuit.svg](../examples/biscuit/biscuit.svg), each beside the file that moves it.

## Every drawing

**Cut it by what moves.** Each thing that moves on its own is its own shape or group. What never moves alone stays with its neighbor: more pieces are more work, not more life.

**Draw what is covered.** A piece that moves shows what was behind it: the inside of the box under the lid, the hill behind the truck, the whole wheel behind the mudguard.

**Let pieces overlap where they turn.** An arm goes on under the body, a lid over the rim, a clapper up into the bell. If two pieces only touch, a gap opens as soon as one turns.

**Give each piece a name that says what it is**: `lid`, `flameInner`, `cloud1`, `cloud2`. L and R are the left and right **of the picture**. A group is named for what moves as one, and its details inside need no names.

**One path, one thing.** Eyes, wheels or stars that a drawing tool has merged into one path need to be separate.

**Draw everything in place, at rest, upright.** Things that take turns, such as an open and a closed eye, lie on top of each other where they belong. Things that appear later, such as sparks, are drawn full size where they end up. A thing that has to grow or squash along its length stands upright or lies flat, because scaling works along the page. What leans at rest, such as a rocket about to leave, is drawn upright too and tilted in Zani with `rotate`.

**Lines that draw themselves are lines.** A check mark, a signature, a trail or the road something travels is one open path with a stroke, starting where the pen starts. A line turned into an outline can't be drawn.

**A shape that turns into another** has the same points in the same order in both drawings: a mouth that opens, a flame that leans.

**Leave room.** Nothing shows outside the canvas. Keep free what a jump, a lid or a burst needs: above it about 80% of the height of an object that opens, or half the height of a character. The place where something lands needs room as well: a lid beside its box takes the width of the lid. What has to leave the screen, such as a rocket, needs a canvas as large as the screen. The ground shadow is a piece of its own, and so is that of anything that lands apart.

**Leave out words and numbers.** The app writes them, in the person's language. Leave the place for them empty and say where it is.

**Few, flat shapes.** 5 to 15 for an icon, 20 to 40 for an object with shade and shine or for a character, up to 100 for a scene. Flat colors and simple gradients. No blur, filters, masks, blend modes, clip paths, photos or live text: they can't be imported. Draw shade and shine as shapes that stay inside the outline of what they lie on. For a gleam that crosses it, draw the gleam whole and say so: Zani cuts it off at the outline with `clip`.

**It has to show on every background.** An app has a light and a dark screen. Dark trousers or a navy outline vanish on the dark one, and white paper on the light one: look with `--back "#14161c"` and `--back "#ffffff"`.

## A picture that was traced

Many tools paint a picture and turn it into an SVG afterwards. It has hundreds of shapes without names, cut up by color: the shine of a window lies in one shape with the shine of the wing, and nothing is drawn behind anything. Naming the shapes doesn't help. The same goes for a picture from an image model. Take it as the example for the look, and draw the thing again:

1. List the pieces that have to move, and what each one looks like where it is covered.
2. Measure. `zani film picture.png -o grid.png` lays a grid over a PNG, JPEG or WebP with the picture's own coordinates on it, and `--crop "200,120,300,300"` shows one piece large with a finer grid. Draw in the same coordinates, and give the drawing room with a larger `viewBox`, such as `-400 -900 2200 2700`. An SVG has no grid, but you know the edges of the crop you chose. There `--crop` counts from the upper left corner of the `viewBox`, also if that isn't 0 0. If the thing leans, measure along its own axis and draw it upright.
3. Draw each piece as one outline of a few curves. Don't copy the traced points.
4. Take the colors from the middle of their areas, light, main and dark, and use only those.
5. For a glossy look, give the piece a gradient, and lay the same outline over it once more with a gradient from see-through to dark on one side. That is shade that follows the form without cutting it up. Shine is one white shape at 30 to 50%. Such a drawing may take 60 shapes.
6. Leave out the picture's background, and glows and shadows that belong to it.
7. Look at both at the same size: `zani film art.svg --beside picture.png -o both.png`. Compare the silhouettes first, then where the large pieces meet, then details.

## Objects and icons

Think of how the real thing is built, and draw its parts from back to front:

| Thing | Pieces, back to front |
|---|---|
| Gift box | `shadow`, `lidShadow` (where the lid lands), `inside`, what comes out, `star1` to `star5`, `box` (with its ribbon), `lid` (a little wider than the box, with its own bit of ribbon, reaching down over the rim), `bow` in the lid: `tailL`, `tailR`, `loopL`, `loopR`, and the `knot` over their ends |
| Envelope | `back`, `flapOpen`, `letter` (drawn raised, as it ends up), `front` (the pocket that hides the letter's foot), `flap` |
| Bell | `clapper` (its rod goes up into the bell), `bell`, `loop`, `badge` |
| Flame | `flame`, `flameInner`, `flameCore`, each standing on the same point, tall enough to bend |
| Plant | `stem` (one curved line from the ground up), `leaf1`, `leaf2` and `flower` as pieces of their own that end on the stem, `pot` in front of its foot |
| Trophy | `handleL`, `handleR` (ends hidden behind the cup), `cup`, `shine`, `stem`, `base` |
| Rocket | `flame` (goes up into the nozzle), `nozzle`, `finL`, `finR`, `body`, `window` |

- **An open box seen from the front** needs its rim all round, or it looks like a box with a dark stripe: `inside` is a light shape, narrower at the top, with a dark one set into it, and the front wall covers its foot. What comes out lies between `inside` and `box`, so that it rises from behind the front wall.
- **What slides into something flat**, such as a letter, is usually longer than that is deep, and its foot would stick out below. Draw it in a group of its own, and say where the envelope ends: Zani cuts the group off there with `clip`.
- Straight from the front is easiest to move. In a view from an angle, a lid can't turn over without a second drawing of it.
- Icons made of lines: give all of them one stroke width, and round ends. Break a line where one half moves without the other.

## Scenes

Draw it in layers that can slide past each other, from far to near, each a group: `sky`, `far` (hills, skyline), `middle`, `ground`, whatever travels, `front`.

- Each layer is complete behind the ones in front of it, and goes on past the canvas on the sides it slides to: by a tenth of the width at the left and right, and at the top and bottom too if the scene moves as the person scrolls.
- The scene fills a plain rectangle. Its round corners are added in Zani.
- **What travels is drawn once, whole, where it sets off**, facing the way it goes. If it isn't seen at first, draw it outside the canvas. Its wheels, sails or rotors are pieces of their own, and wheels need spokes or a mark, or nobody sees them turn.
- Draw the way it goes as one open line called `route`, from start to end, where the wheels or the keel touch.
- **Clouds** and other things that drift past are separate pieces, `cloud1`, `cloud2`, each narrower than the canvas and drawn where it is at the start. Zani lets each leave on one side and come back on the other.
- **Waves** are a band with a whole number of equal waves, one more than fits the canvas, sticking out on the side they come from. Everything on the band, such as foam, repeats at the same step. Then it can move on by one wave for ever. The same goes for a road with stripes, or a fence.
- **Houses and trees that go past for ever**, behind somebody who walks, are a pattern as well. Draw one round of it, at least as wide as the canvas, that starts as it ends. Zani repeats it. This one doesn't go on past the canvas, whatever `zani art` says about the other layers.
- **A character in a scene** is drawn like any other, [from the front](#characters-from-the-front) or [from the side](#characters-from-the-side), and all of it lies in one group, such as `child`, between what is behind it and what is in front. `zani art` and `zani rig` then take `--part child`.
- **What stands in water** needs its reflection, and a strip in the color of the water over its foot, as pieces that travel along but don't rock with it.

What makes it a picture rather than a pile of things:

- One horizon, a third or two thirds up. One light: the shine is on the same side of everything.
- The further away, the paler, bluer and plainer. The strongest contrast is where the action is.
- One strong color, in three or four places. All the others are related.
- Large, middle and small things, and one of them clearly the main one. Let some run out of the picture.
- Keep the middle quiet if a card or a button lies on top.

## Characters from the front

### The pose

- Facing the viewer, standing or sitting straight, looking ahead.
- **Head and body share one point of view.** A turned face on a front-on body looks wrong as soon as it moves.
- Arms hang free, a little away from the body, and are long enough for a raised hand to show beside the head. The larger the head, the longer they need to be. Nothing in the hands. Draw a cup or a phone as a part of its own.
- Leave about half the character's height free above it for jumps, and about half its width on each side for arms and somersaults.

### The pieces

With these names, `zani rig` finds the joints and lends the character its moves.

| Name | What | Notes |
|---|---|---|
| `torso` | The body without arms, legs or head | Complete, also where something covers it |
| `neck` | From under the chin to under the collar | Before `torso` in the order, and shaded or outlined like the skin. Leave it out if the head sits right on the body |
| `head` | Everything on the head | A group: the skull, hair, ears, nose and face |
| `hairBack` | Hair that hangs below the chin | Complete, also behind the head and the back. **The very first piece after the shadow**, not in `head`: it hangs behind the body, and `zani rig` still ties it to the head. Hair that ends above the chin is the first piece in `head` instead, and a `bun` or a pony tail lies behind that, as a piece of its own |
| `armL` `armR` | Shoulder to wrist | An even tube, slightly bent at most. Smooth arms bend best |
| `handL` `handR` | | Inside the arm's group. For a wave with an open hand draw it twice, as groups in `handL`: `fistL`, and `palmL` hidden. The thumb of the open one is on the outside while the arm hangs, and points to the head once it is up |
| `legL` `legR` | Hip to ankle | |
| `footL` `footR` | | Flat on the ground |
| `tail`, `earL` `earR` | For animals | |
| `shadow` | On the ground | Apart from the character |

### The joints

An arm goes on inside the body, with a round end, about as far as it is wide. The piece in front hides it. In a front view the arms come after `torso` and before `head`, and [bring the shoulder along](#the-shoulder) if they have an outline. Arms without an outline can also go behind the body. When the head is wider than the shoulders, as on most mascots, draw them after `head`, or a raised hand hides behind the cheek, and give the hands another colour than the face: see [the cat](../examples/cat/cat.svg).

```
wrong   body | arm          the arm stops at the edge of the body
right   body (  arm         the arm's round end lies on or under the body
```

#### The shoulder

Without outlines a sleeve only has to overlap the body in the same colour, and nothing comes apart: see [Priya](../examples/priya/priya.svg). Draw people that way unless the style asks for lines. When the character has an outline, each piece has its own, and the shoulder needs care: with a line of its own on the body it comes apart as soon as the arm goes up. **So the arm brings the shoulder along: its outline is one line, from beside the neck over the shoulder, down the outside, round the cuff and up the inside to the armpit.** This is `armL` of a person, drawn over the torso:

```svg
<g id="torso">
  <path d="M465 798L452 801L441 822L428 858L433 882C434 900 ... Z" fill="#f6b72f" stroke="none"/>
  <path d="M452 801L465 798C474 825 526 825 535 798L548 801" fill="none"/>
  <path d="M433 882C434 900 ... 567 882" fill="none"/>
</g>
<g id="armL">
  <g id="handL">...</g>
  <path d="M452 801C430 807 ... 430 935 433 882L450 881L456 855L452 801Z" fill="#f6b72f" stroke="none"/>
  <path d="M452 801C430 807 ... 430 935 433 882" fill="none"/>
</g>
```

- **The sleeve is a fill without a line, and over it the same outline as an open stroke.** Between its two ends the fill goes a little way into the body, and the stroke leaves that side open.
- **Both ends stay on the body, exactly where its lines begin**: the collar ends at the upper one, and the side of the torso starts at the lower one. `zani rig` finds them, writes them down as `shoulder`, and lets the arm turn close to the upper one.
- The torso has no line over the shoulder. Its fill there stays under the sleeve and goes past the straight line between the two ends by a few units, or a thin gap shows.
- Keep the outline simple: one long curve down the outside and one up the inside. Every extra point in it is a bump once the arm bends.
- A strap that crosses the shoulder is drawn after the arms.
- Under a hood or a wide collar, let the sleeve go on well beneath it instead, and close the lower edge of the hood with its own outline.

Film a wave and a cheer with `--crop` on the shoulder and the elbow before you call an arm done. In the whole picture, a bad one is easy to miss.

A skirt, a dress or a long coat belongs to `torso`. The legs go on under it up to the hip, straight: a third of the way from the ground to the neck at least, or the hem tilts in a crouch.

### The faces

A face doesn't bend from one expression into another. It is swapped, so draw each one, in place, on top of the others:

- `calm`: at rest, with `lids` in the same group
- `happy`: eyes closed in arcs, open smile
- `shocked`: wide eyes, open mouth
- `sad`: brows up in the middle, mouth turned down

An animal that sits facing you (`--for pet`) also has a use for `content`, `curious`, `thinking`, `sleepy`, `asleep` and `yawning`. In `yawning`, put the open mouth in a group of its own called `yawn`: it opens and shuts while the eyes stay as they are.

Its front legs are its arms, and lift off the body to wave, wash and cheer:

- **Without outlines, give the front legs the color of the body where they join it.** In another color their round tops show on the chest, and look stuck on once a leg is up. Set them off from the body lower down: darker haunches behind them, the light chest between them, a stripe or two below the elbow.
- The light chest is part of `torso`, and the legs lie over it. Start each leg at the outer edge of the body with a small round top, and let it slant in to the paw. Leave a strip of the body's color between that top and the chest, or the top shows on the chest once the leg is up.
- Run the shoulder and the leg in one smooth line, an even tube of about the width of the paw. The top fits under the fur beside the light chest.
- Give both sides of the leg a thin, tapering line in a slightly darker color, from below the shoulder to the paw. Without it a raised leg can't be told from the body behind it, which has the same color.
- Draw `armL` after `armR`: it is the one that goes to the chin, past the other.
- In `footL` and `footR`, draw a short hind leg above the paw, in the color of the haunch. It can't be seen while the animal sits, and hangs down when it jumps.

Each is a group with the eyes, brows and mouth of that expression. Blinking needs `lids`: only the closed eyes, as two curved lines, without brows or mouth. More are welcome, and `zani` can use any name.

Leave them all visible when you export from Figma, which drops hidden layers. Files that do keep hidden layers are fine: they are imported out of sight.

### A head that turns

The head [looks round](characters.md#looking-round) by itself if its pieces can move past each other:

- The skull is complete under the hair, and the back of the hair complete behind the skull, as two pieces: `hairBack` first, then `earL` `earR`, `skull`, the face, and `fringe`.
- Where the front and the back of the hair meet in one color, leave the outline of the front open, and let that of the back go on behind it.
- Ears at the side of the head go in under the skull by about half, so that no gap opens when one comes out.
- Eyes, nose, mouth and cheeks stay clear of the edge of the face, by a tenth of its width or more.
- The name says how far something stands out: call it `nose`, `muzzle` or `beak`. `glasses` and `lenses` keep their shape.
- In `calm`, put the pupils, or eyes that are only dots, in a group called `irises`. They look a moment before the head does. Lashes go in there as well, as lines that touch the eye: they are out of sight while it is shut.

### The style

If nobody has asked for a style, take the one that moves best here: a **super-deformed (SD, chibi) cartoon** in flat colors **without outlines**, neighbors told apart by clearly different colors. The big head shows its expression on a small screen, short limbs have little to bend wrongly, and a sleeve over a body of the same color shows no seam, however far the arm goes up. With an outline the shoulder has to be drawn [with care](#the-shoulder).

| Whole height | Good for |
|---|---|
| 2 to 2.5 heads | Mascots and small animals. The arms hardly reach past the head, so waves and cheers stay small |
| **About 3 heads** | The usual choice for people: still a big face, and arms and legs long enough to wave, walk and sit |
| 4 to 5 heads | Older or more serious characters. Faces need more room on the screen, and stiff knees and elbows show |

Lifelike proportions, painterly shading, fur, sketchy or broken lines and loose, layered clothes don't suit it: they are lost when the picture is drawn again, or come apart when it moves.

- Big, clear features, so that expressions read when it is small on a phone.
- Leave out folds, patterns and textures.
- Exaggerate one or two things that make it this character: a cap, ears, a tail.

## Characters from the side

For walking, running and riding across the screen.

- Head, body and feet all face **right**. The app can flip the whole picture for the way back.
- Instead of L and R, name arms and legs `near` and `far`: `nearLeg`, `farLeg`, `nearFoot`, `farFoot`, `nearArm`, `farArm`, `nearHand`, `farHand`.
- From back to front: `shadow`, far arm, far leg and foot, near leg and foot, `tail`, `torso`, `head`, near arm. Both legs go behind the torso, so that a jacket or skirt hangs over the hips when they swing.
- Draw the far arm and leg a shade darker, or nobody can tell which leg is which. The near arm hangs in front of the body all the time: give it another color or shade than the torso, or it disappears.
- Standing with both feet flat, under the hips, and one leg hiding most of the other. **Draw the far leg whole all the same.** Arms hang straight down.
- What it carries, such as a bag, is a group of its own, named for what it is.
- Legs and arms are even tubes from hip to ankle and shoulder to wrist, without a fold at the knee. The simplest is one straight open path with a wide stroke and round ends. Zani bends them. The hip end goes up into the torso by as much as the leg is wide, and the ankle end down into the shoe.
- Leave a stride free on both sides, about a third of the character's height, and half its height above it for jumps.

## Animals on four legs

From the side, for walking, running and sitting down.

- Head, body and paws all face **right**, and it stands on all four, tail up or back.
- Eight pieces for the legs: `foreNearLeg`, `foreNearPaw`, `foreFarLeg`, `foreFarPaw`, `hindNearLeg`, `hindNearPaw`, `hindFarLeg`, `hindFarPaw`. A paw is its own piece beside the leg, not in it.
- From back to front: `shadow`, `foreFarLeg` and paw, `hindFarLeg` and paw, `tail`, `torso`, `hindNearLeg` and paw, `foreNearLeg` and paw, `neck` or a collar, `head`. The near legs lie **over** the torso, or they come out from under the belly like table legs.
- The far legs are the near ones once more, whole, a tenth of the body's length further right and clearly darker, paws too.
- **Decide how long its legs are**, because that decides how they move. For something small and cute, such as a puppy, a kitten or a lamb, draw a big round head and short, thick legs: what shows of a leg below the belly is a fifth of the whole height or less. Such a leg has no joint. It swings from the body and stretches a little. Long thin legs make any animal look like a horse.
- A front leg is an even tube, straight down from the shoulder. A short hind leg is the same, only wider where it leaves the body: its back goes on from the rump in one line, and its front is one short, gentle curve. No circle for the thigh, which looks like a ball stuck to the body.
- A long hind leg, of a hound, a deer or a horse, narrows from the thigh to a heel a little below its middle that stands out to the **back**, and goes straight down from there to the paw. Draw that heel, because a joint is put there: the back of the leg stands out there by three quarters of the leg's width or more. Without it the leg has only a knee.
- Every leg goes on up into the torso with a round end, by about its own width, and down into the paw.
- No line across the shoulder or the thigh: draw each near leg as a fill without a line, and after it, in the same group, only its front and its back as open strokes that begin where the leg leaves the body. If the torso is outlined, do the same with its colored patches: fills first, one line round all of it last.
- `head` holds the skull, `muzzle`, `nose`, `ear`, and the faces `calm` (with `lids`, and `talk` if it speaks) and `happy`. One eye is enough. An ear that hangs or stands freely is a piece called `ear`, and swings.
- `tail` starts inside the torso, by a little more than it is wide, and is one long, even or tapering shape, or there is nothing to wag.
- No stripes or spots on the legs, where they get crushed as the leg folds. Put them on the torso, over the thigh.
- Leave half its height free above it, and a third of its length on each side.

## A set that belongs together

Things in one app should look as if one person drew them. Decide this once, and put it at the top of every order, word for word:

```
Style: flat, no outlines. Rounded corners, radius about 1/12 of the object. Seen straight from the front.
Colors, no others: #3350e6 main, #a9bbfb light, #1b2238 dark, #ffc53d accent, #ffffff white. Shade is the same color one step darker, on the lower right. Shine is white at 35%, on the upper left.
Canvas 320 x 320. The object is 150 tall and stands on y = 276. The thinnest line is 6.
```

Give the first drawing that turned out well along with it: "in exactly the style of this SVG". Draw all of a set on the same size of canvas, or their lines come out in different widths.

## Exporting

- SVG, with layer names as ids. In Figma, tick **Include "id" attribute** in the export settings.
- Presentation attributes rather than CSS classes. In Illustrator, set Styling to **Presentation Attributes** and Object IDs to **Layer Names**.
- Text turned into outlines, if there must be any.

## With an image model

An image model paints better than anyone writes SVG, and a language model cuts up better than anyone traces. If you can reach both, let each do its part. The picture never moves itself: it is the example that you draw from. Proportions, pose and colors come through to the end. Texture, soft light and fine detail don't, so a dear model is wasted on them, and three cheap pictures to choose from are worth more than one fine one.

If there is a picture already of who it should be, a photo, a painting or a character in another style, start with [Any picture as the start](#any-picture-as-the-start).

1. Write down the [style](#a-set-that-belongs-together) and the list of pieces first.
2. Have the picture painted, with [a prompt for pictures](#prompts-for-a-picture). Two or three of the same, at the shape of your canvas.
3. [Choose one](#choosing-the-picture). If none will do, change the prompt and try once more. If you work for somebody, show them the pictures: they see at once what you may miss.
4. [Draw it again](#a-picture-that-was-traced) as an SVG with exactly the pieces on your list. The picture says what it looks like, this page says how it is cut up. Where they disagree about a proportion, the picture is right. Where they disagree about a joint or an overlap, this page is.
5. `zani film art.svg --beside picture.png -o both.png` puts the two next to each other. Go on until the silhouettes agree. Then `zani art`, and `zani rig` or `zani import`.

**Calling the model.** Any will do that paints flat illustrations. Look up the call in the documentation of the one you can reach. Read the key from the environment, and never write it into a file of the project. Pictures cost money: say what it will cost and have that agreed, make one, compare the bill, and only then make the others. Keep each picture together with the prompt it came from.

### Any picture as the start

Hardly any picture that somebody hands you can move as it is: the character is half turned, has its hands in its pockets, hair over its shoulders, wide sleeves. Have an image model that takes pictures along (an edit model) draw it again first, as the same character in a style and a pose that can move. A cheap one is enough. The picture goes to an outside service, so ask before you send one that may be private.

Send two pictures: the one you were given, which says who it is, and one that says how it stands. For people that is [poses/person.png](poses/person.png), about 3 heads tall. For animals and other mascots on two legs it is [poses/mascot.png](poses/mascot.png), 2 heads tall: with the person's pose they come out long and lose their charm.

For a person:

```
Redesign the character in the FIRST picture as a cartoon that is easy to animate with a puppet rig.
The first picture says WHO it is: keep what makes this character recognizable (hair shape and color, skin tone, facial features, the clothes and their colors, one signature item).
The SECOND picture says only HOW the character stands: copy its pose, its proportions (about three heads tall, large head) and its straight, simple arms and legs. Don't copy its face, hair, clothes or colors.
- Straight front view, standing upright, looking at the viewer. Both arms hang down, slightly away from the body, with empty relaxed hands and background visible between each arm and the body. Legs slightly apart.
- Arms are plain tubes of even width. Sleeves are short, or long and close-fitting; turn wide or loose sleeves into these.
- Nothing crosses or covers the shoulders: put long hair behind the shoulders and back, leave out bag straps, and turn a bag into something small worn at the waist. Coats become short and simple.
Draw it in this style, exactly:
- Flat vector illustration: solid areas of one color each, with crisp edges. No outlines anywhere, no gradients, no texture, no pattern on the clothes, no cast shadows. Neighboring parts are told apart by clearly different colors, not by lines.
- Few, large, simple, beautifully shaped areas; an appealing, charming face with clear simple features and a calm, closed-mouth smile.
- Plain [white] background, nothing else in the picture, no text, no ground. The whole character is in view with space around it.
```

For a mascot on two legs, the lines before the style become:

```
Redraw the character in the FIRST picture as a small, chubby mascot, easy to animate with a puppet rig.
The first picture says WHO it is: [a cream white cat with grey-brown patches over the ears, a teal sweater and dark boots]. Keep its face, colors and markings.
The SECOND picture says only the PROPORTIONS and the pose: the whole character is just TWO heads tall. The head with its ears is as tall as everything below it, and much wider than the body. The arms are short, the legs very short stubs. Copy these proportions closely. Don't copy its face, fur, clothes, colors or black outlines.
- The face matters most: [big glossy round dark-brown eyes, set low and wide, each with one large and one small white highlight; a tiny nose and mouth close together between them; lots of empty forehead above].
- Straight front view, symmetrical. Both arms hang down and out, away from the body, with mitten paws and background visible between each arm and the body. Arms are plain tubes of even width. Nothing covers the shoulders. The paws have another color than the face.
- One thick tail comes out from behind the hips to the right side of the picture, joined to the body, in full view, in a color clearly different from the body.
```

For an animal that sits facing you (`--for pet`), send only the picture you were given:

```
Redraw the [ginger tabby kitten] in the picture as a charming mascot, easy to animate with a puppet rig. Keep who it is: [a white chest, white paws and a striped tail], sitting and facing us.
- It reads as a [cat] at first glance, not as a hamster, a bear or a dumpling. The head is only slightly wider than tall, with neat cheeks that taper to a small soft chin: no wide flat oval, no puffy cheeks. [Two tall, pointed, upright ears, each about a third of the head's height.]
- [Big round dark-brown eyes, each almost a third of the head's height, with one large and one small white highlight; a small nose and a small smiling mouth close below them; three stripes on the forehead, two on each cheek.] Nothing stern: no eyeliner, no slanted lids, no marks that look like eyebrows.
- The body sits upright, slim at the neck and shoulders and wider at the haunches, about as tall as the head. A light chest patch that tapers down.
- Two straight front legs side by side, clearly apart from each other. The shoulder and the leg are one smooth shape down to a small round paw, without a step. The haunches behind them are a slightly deeper color. The two hind paws peek out at the sides.
- One thick tail curls up from behind the hips on the right side of the picture, joined to the body, in full view. Straight front view, symmetrical apart from the tail.
```

If only the face is wrong, send the result back with "The same picture again. Change ONLY the head", and say what the eyes should be like. The body stays as it is.

For an animal on four legs, send only the first picture:

```
Redesign the animal in the picture as a cartoon that is easy to animate with a puppet rig. Keep what makes it recognizable: its kind, its colors and markings, ears, tail, and collar or other signature item.
- Side view facing right, standing on all four straight legs, all four fully visible and apart from each other, the two far legs in a slightly darker color. The tail is free of the back but joined to the body. The head is large and clear of the front legs. The ear has another color than the head behind it.
```

- Describe the face feature by feature. "Cute" alone gives small eyes far apart in an empty face, and no rig makes up for that.
- For a white character, order a pale grey-blue background, or its edge can't be seen.
- Show the result beside the picture it came from, and ask whether it is still the same character, before you draw it again.

[Priya](../examples/priya/priya.svg) was made this way from a drawing with thick outlines, wide sleeves and a bag across the shoulder. For [the cat](../examples/cat/cat.svg) there was no picture to begin with: its prompt described it in words, and only the mascot's pose went along. From here go on with [Choosing the picture](#choosing-the-picture).

### Prompts for a picture

The prompts for characters ask for an SD cartoon about 3 heads tall, which is [the style that moves best](#the-style). For another one, change those words and the line about the outline, in every prompt of the set alike. They say what it looks like, in plain sentences. No ids, coordinates, layers or SVG: an image model paints such words into the picture or ignores them. Replace what is in brackets, and keep the last lines, which make the picture easy to draw again.

For a person or anything on two legs, from the front:

```
[A cheerful young woman], full body, strict front view, standing straight and symmetrical, looking at the viewer. Cute super-deformed (SD, chibi) cartoon, the big head about one third of the whole height. [Long auburn hair that falls behind her shoulders, with a side-swept fringe]; the neck is clearly visible. [Simple dot-like eyes, small nose, gentle smile.] [Mustard yellow sweater, teal knee-length skirt, white sneakers.] Both arms hang down a little away from the body, with a gap between arm and body, empty hands. The legs stand apart.
Flat 2D vector illustration for a mobile app, solid flat colors with no gradients and no texture, [no outlines, neighboring parts in clearly different colors], large simple rounded shapes, few details.
Plain white background, no ground, no shadow, no text, nothing else in the picture.
```

Say how old the character is and what it is like, or you get a small child without a character: "a confident teenage girl of about sixteen, big oval eyes with lashes, soft raised eyebrows, a lopsided grin". Say "hood down" if there is one.

From the side, the first lines become:

```
[A girl with a backpack], full body, exact side view in profile facing right, head, body and feet all pointing right, one eye visible. Standing straight, both feet flat on the ground. Cute super-deformed (SD, chibi) cartoon, the big head about one third of the whole height. The near arm hangs straight down beside the body in a color that stands out from the clothes.
```

For an animal on four legs:

```
A cute small [puppy], full body, strict side view facing right, standing still on all four legs. A big round head almost as tall as the body with its legs, a short plump body, very short stubby soft legs only about a quarter of the total height, the belly close to the ground, small round paws. All four legs are visible: the two far legs a darker shade and slightly offset from the near ones. [Caramel brown fur with a cream muzzle, belly and paws, one floppy ear, a red collar, a short tail pointing up], mouth closed. Not a horse, no long legs, no hooves.
```

For an object or an icon:

```
[A closed gift box with a big bow], one single object, seen straight from the front, upright and centered, all of it in the picture with free space around it. Large simple parts that are easy to tell apart: [box, lid, ribbon, bow].
```

For a scene, order the background without whoever acts in it, and the actor in a picture of its own:

```
[A small harbor in the evening], a wide scene in clear layers: [sky, far hills, houses, quay, water in front]. Seen straight from the side at eye level. The further away, the paler and plainer. One light from the upper left. Room in the middle for [a boat]. No people, no animals, no vehicles, no text.
```

End every one with the same two lines about the style and the background, a scene without the white background. Put the colors of your set in words and as hex codes: a model comes close, and you put them right when you draw it again.

### Choosing the picture

Look at each at full size, and answer all of these:

- Do you still recognize it at 60 pixels, and do you like it? Charm can't be added later.
- Is the view exact? In a front view both ears, shoulders and feet are at the same height. In a side view one eye shows, and no chest.
- Is all of it there, with nothing cut off at the edge?
- Is it the age and the character that were asked for?
- Can you see where each arm and leg begins and ends? White between arm and body, between the legs, and nothing in the hands.
- Are the proportions those of a character that can move: a big head, short even limbs, a neck that shows if the head has to turn?
- Is every area one color? If not, can you say which one it should be?

A no to the first four is a reason for another picture. The rest can be put right as you draw: move the arm off the body, leave out a detail.

| What went wrong | Put into the prompt |
|---|---|
| The animal looks like a horse | "very short stubby soft legs only about a quarter of the total height, the belly close to the ground", and "not a horse, no long legs" |
| The thigh is a ball stuck to the body | "smooth hind legs that go on from the rump in one line, no circle on the thigh" |
| A mascot comes out long and thin | Send [poses/mascot.png](poses/mascot.png) along, and "the whole character is just TWO heads tall" |
| Hair covers the neck and the shoulders | "the hair falls behind her shoulders, the slim neck is clearly visible" |
| Half turned instead of from the side | "exact side view in profile, only one eye visible, both feet pointing right" |
| Arms lie on the body, hands in pockets | "both arms a little away from the body, empty open hands" |
| It looks like a small child | The age in years, "slim, with longer legs", and a head of about a quarter of the height |
| It looks bland | The eyes, the eyebrows and the mouth one by one, and what sort of person it is |
| It looks angry, or like a boy instead of a girl | "soft raised eyebrows, friendly", or "clearly a girl, long lashes" |
| Shine, fur, gradients | "solid flat colors with no gradients and no texture, few details" |
| A ground, a frame, letters, a second figure | "nothing else in the picture", and name the thing: "no ground, no text" |

If the same thing goes wrong twice, take the best picture and put it right in the drawing. More pictures seldom help.

### The same character again

Pictures of the same prompt show different characters. For another view or pose, send the chosen picture along, if the model takes one: "Exactly the character in this picture, same proportions, colors and outline, now in exact side view facing right." If it takes none, repeat the whole prompt word for word and change only the view.

For another **expression** or a raised arm you need no picture. Draw the new eyes and mouth into the SVG, in the style that is there, and leave the pose to the rig. That always fits, and costs nothing.

## To give to an image tool

What comes back depends on how the tool works:

- **It writes the SVG as text**, as language models do, you perhaps among them: it follows these prompts well and gives every piece its name. Render it and look: what is wrong is usually a proportion, and is put right in a second round.
- **It paints a picture and traces it, or draws vectors of its own**: it looks richer, but one thing is spread over many nameless shapes, nothing is drawn behind anything, and a promise of layers often means one for each color. Take such a picture as the example for the look, and have it [drawn again](#a-picture-that-was-traced) by the first kind: "Redraw this picture as an SVG with exactly these pieces". Cut up the file itself only if it has few shapes.

These prompts order an SVG. A model that paints needs [a prompt for a picture](#prompts-for-a-picture) instead. Every prompt starts with the same lines. Put your [style](#a-set-that-belongs-together) in the third.

```
Draw [a closed gift box with a big bow] as one SVG, viewBox 0 0 [320 320]. [The box] is [150] tall and stands on y = [276], in the middle.
It will be animated: [the lid flies up, turns and lands at the right, the bow bounces, a star rises out of it].
[Style]
Use groups or shapes with exactly these ids, from back to front: [shadow, inside, star, box, lid, and in the lid: tailL, tailR, loopL, loopR, knot].
Each piece is complete, also where another one covers it, and reaches under or over its neighbor where it turns.
Never put two separate things into one path. Lines that draw themselves are open paths with a stroke.
Presentation attributes only. No filters, masks, clip paths, text, CSS, <use> or images. At most [40] shapes.
```

For a scene, add:

```
Every layer goes on [40] past the left and right edges of the viewBox and is filled in behind what stands in front of it. No rounded frame.
One light from the [upper left]. The further away, the paler and plainer. [Orange] is the only strong color, in at most four places.
[The van] is drawn whole, at the left end of its way, facing right. Its wheels are groups with a hub and spokes: wheelBack, wheelFront.
Add an open path with the id route, fill none and a stroke, along which the wheels touch the ground, from left to right.
```

For a character from the front, use this one instead:

```
Draw [a cheerful bear barista in a green apron] as one SVG, viewBox 0 0 1300 1500.
Front view, head and body facing the viewer, standing straight, centered on x = 650, feet at y = 1440, the highest point (ears, hair or hat) at about y = 540, nothing in the hands.
Flat colors, no outlines, neighboring parts in clearly different colors, rounded shapes, big head, at most 50 shapes. No filters, masks, text, CSS or clip paths.
Use groups or shapes with exactly these ids: shadow, hairBack (if the hair is longer than the chin), tail (if it has one), legL (containing footL), legR (containing footR), neck (if one shows), torso, armL (containing handL), armR (containing handR), head.
L is the left side of the picture. That is also their order, from back to front: long hair hangs behind the whole body, the neck is behind the torso, and the arms are over it.
Each leg is an even tube that continues under the torso by about its own width. Each arm is an even tube that lies over the torso and goes on inside it at the shoulder, the sleeve in the same color as the torso there. The arms are long enough for a raised hand to show beside the head. Draw the torso complete, also where it is covered.
Never put two separate things, such as both eyes, into one path.
Inside head, draw the skull, hair, ears and nose, then four groups in the same place: calm, happy, shocked and sad, each with only the eyes, brows and mouth of that expression. Inside calm, add a group called lids with only the closed eyes. Give lids and all but calm display="none".
```

If the style has outlines, take the line about the arms from [the shoulder](#the-shoulder) instead.

And for one from the side:

```
Draw [a girl with a backpack] as one SVG, viewBox 0 0 900 1000.
Seen exactly from the side, facing right: head, body and feet. Standing straight, centered on x = 450, feet flat at y = 940, the top of the head at about y = 240.
[Style]
Use groups or shapes with exactly these ids, from back to front: shadow, farArm (containing farHand), farLeg, farFoot, nearLeg, nearFoot, torso, head, nearArm (containing nearHand).
The far arm and leg are complete, in the same place as the near ones and a shade darker. The near arm has another color than the torso.
Each arm and leg is one straight open path with a wide stroke and round ends, that goes behind the torso by about its own width. The legs end inside the shoes.
Inside head, draw the skull, hair, ear and nose, then two groups in the same place: calm and happy, each with only the eye, brow and mouth of that expression. Inside calm, add a group called lids with only the closed eye. Give lids and happy display="none".
Never put two separate things into one path. No filters, masks, clip paths, text, CSS or images. At most 40 shapes.
```

And for an animal on four legs:

```
Draw [a friendly brown puppy with a red collar] as one SVG, viewBox 0 0 1000 900.
Seen exactly from the side, facing right, standing on all four legs, paws flat at y = 850, the top of the head at about y = 250, from x = 170 to x = 830.
A big round head, a short plump body with the belly close to the ground, and short thick legs with round paws. Not like a horse.
[Style]
Use groups or shapes with exactly these ids, from back to front: shadow, foreFarLeg, foreFarPaw, hindFarLeg, hindFarPaw, tail, torso, hindNearLeg, hindNearPaw, foreNearLeg, foreNearPaw, [collar], head.
The far legs and paws are complete, the same as the near ones, 50 further right and clearly darker.
Front legs are short even tubes. Hind legs are the same, only wider at the top: the back goes on from the rump in one line, the front is one short gentle curve. No circle for the thigh.
Each leg goes up into the torso with a round end by about its own width, and down into its paw. The near legs lie over the torso: each is a fill without an outline, and then only its front and back edge as open strokes, so that no line crosses the shoulder or the thigh.
The tail is one smooth shape that starts inside the torso.
Inside head, draw the skull, muzzle, nose and ear, then two groups in the same place: calm and happy, each with only the eye and mouth of that expression. Inside calm, add a group called lids with only the closed eye. Give lids and happy display="none".
Never put two separate things into one path. No filters, masks, clip paths, text, CSS or images. At most 40 shapes.
```
