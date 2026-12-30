<p align="center">
  <a href="https://flowlab.io/game/play/3208429" title="Flowdoom - Flowlab">
    <img src="assets/logo.png" width="660" alt="Flowdoom">
  </a>
</p>

<p align="center">
  <img src="assets/screenshots/e1m1-trench.png" width="853" alt="Shooting at a zombie in the trench of E1M1">
</p>

# What is Flowdoom

It's the most ambitious project I have ever made. A full rebuild of Doom's logic in [Flowlab](https://flowlab.io), using [Freedoom](https://freedoom.github.io)'s [assets](assets) and [audio](sounds). You can play it at [Flowdoom - Flowlab](https://flowlab.io/game/play/3208429), and this repo holds its assets, audio, [converting scripts](scripts) and V1's behavior graph.

# Screenshots

<p align="center">
  <img src="assets/screenshots/e1m1-bridge.png" width="49%" alt="The bridge over the trench in E1M1">
  <img src="assets/screenshots/levels.png" width="49%" alt="The list of levels in the menu">
</p>

# Development

Every single aspect of this seemed impossible at some point. My very first working iteration of this engine was using pure expression blocks running Haxe (No custom behaviors) and it really showed in quality and performance. There were (And are) a lot of constraints about drawing a whole level while keeping fidelity and speed, so I had to contact a lot of better programmers than me and build my own behavior converter so that this could be achieved. A draw/uv behavior would have made my life so much easier... Anyways, here you have a peek at the tip of the iceberg of V1's code. Jumpscare warning: You can see the rest of it [here](https://revivedtwice.github.io/Flowdoom/graph/).

[![The top of the engine graph: a column of blocks with hundreds of wires falling out of it](docs/graph/preview.webp)](https://revivedtwice.github.io/Flowdoom/graph/)

After building the first prototype, and knowing that fully making a Doom game was pretty much plausible, I had to rebuild almost the entire engine, with improved rendering and calculation speed. I moved from using raycasts to render strips (Similar to the old-fashioned way of making 3D in Flowlab) to an actual BSP renderer. There are quite a lot of things regarding that process, so you can read my explanation of [how I made it](docs/development.md). Thanks to all the people who made this possible, and I'm proud of being able to put this amazing project out..!

# Credits

- Everyone who worked on Freedoom: [credits](credits.txt)
- [Flowlab](https://flowlab.io), and its amazing community

# Legal

My scripts and docs in this repository are under the MIT license in [LICENSE](LICENSE). Freedoom's levels, art, sounds and music are under the BSD 3-Clause license in [freedoom-license.txt](freedoom-license.txt) (Contributors are listed in [credits.txt](credits.txt)).

This is a fan project. It is not related to Freedoom, id Software or Bethesda.
