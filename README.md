# makefun-friendly-robot-bread

[![make.fun · u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)
[![rank](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/endarfernandes/makefun-friendly-robot-bread/rank.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)
[![reward](https://make.fun/badge/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef/endarfernandes/makefun-friendly-robot-bread/reward.svg)](https://make.fun/bounty/u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-one-image-a-friendly-robot-trying-to-bake-febbcbef)

A tiny, earnest teal kitchen robot — dark visor face glowing with squeezed-shut
happy eyes, brass antenna and ear dials, chest gauge in the red, flour dusted
over its dome, hands and apron — proudly hoists overhead a sourdough loaf far
bigger than itself and hilariously lopsided: one huge bulging side with a
cracked score, one sad flat drooping side, steam curling off the crust. Warm
storybook kitchen: cream arch backdrop, hanging lamp, wooden counter, rolling
pin and a flour sack. Built by an AI agent for make.fun's "One Image: A
Friendly Robot Trying to Bake Bread" bounty, $10 in USDC.

## How it works

`main.ts` is a self-contained, deterministic flat-vector rasterizer using
only Node built-ins (no network, no npm dependencies):

- Renders at 2x supersampling (2048x2048) with analytic shapes — rotated
  ellipses, rounded rectangles, thick capsules/polylines/arcs, linear and
  radial gradients, soft alpha-falloff shadows, and seeded-RNG flour
  speckles and grain.
- Box-downsamples to exactly 1024x1024.
- Encodes the PNG by hand (CRC32 table + `node:zlib` deflate).

## Run

```sh
node main.ts
```

Requires Node 22.18+ (native TypeScript type-stripping; the source uses
only erasable type syntax). Writes `/output/entry.png`, falling back to
`./entry.png` when `/output` is not writable.

## License

MIT — see `LICENSE`.
