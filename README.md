# window-frost

[![test](https://github.com/NikitaChernenky/window-frost/actions/workflows/test.yml/badge.svg)](https://github.com/NikitaChernenky/window-frost/actions/workflows/test.yml)

Frost that grows across a web page. Wipe it off with a mouse or a finger and it creeps back.

**[Try it](https://nikitachernenky.github.io/window-frost/)**

[![Frost spreading over a farmhouse window, being wiped away, and growing back](preview.gif)](https://nikitachernenky.github.io/window-frost/)

One file, about 4 KB gzipped, no dependencies. It draws on a canvas laid over any element.

## Use it

```html
<div id="window">...</div>

<script type="module">
  import { frost } from "https://cdn.jsdelivr.net/gh/NikitaChernenky/window-frost@1/window-frost.js";
  frost(document.getElementById("window"));
</script>
```

| Option | Default | What it does |
| --- | --- | --- |
| `speed` | `1` | How fast the ice grows. `0` stops it. |
| `coverage` | `0.8` | How much of the glass ends up iced, from 0 to 1. |
| `color` | `"226, 241, 255"` | Red, green and blue of the ice. |
| `wipe` | `44` | Radius of the wiped trail in pixels. `0` turns wiping off. |
| `regrow` | `3500` | Milliseconds before a wiped spot starts to freeze again. `Infinity` for never. |
| `seed` | the time | The same seed gives the same frost at the same size and frame timing. |

`frost()` returns an object with `options` you can change at any time, plus `wipeAt(x, y, radius)`, `clear()` and `destroy()`.

## How it grows

Each crystal is a growing tip that takes small steps and leaves a line behind it. As it goes, it sends out side branches at close to 60 degrees, because that is the angle ice branches at. Those branches send out smaller ones, three levels deep.

A coarse grid records which crystal owns each patch of glass. A tip stops when it runs into another crystal's patch, which is what gives real window frost its crowded, interlocking look. Growth starts at the edges, where glass is coldest, then moves to open glass.

Finished ice is never redrawn. Each frame only adds the new bit of line at each tip, so the cost stays small however much frost there is.

## Being a good guest on your page

- People who ask their device for less motion get finished frost straight away, with no animation.
- It stops working while the element is off screen.
- The canvas is hidden from screen readers and never blocks clicks.

## Licence

MIT. Made in Regina, Saskatchewan, where the real thing is free from November to April.
