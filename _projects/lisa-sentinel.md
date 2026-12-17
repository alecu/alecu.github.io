---
title: The Lisa Sentinel
layout: game
# Not one of the homepage cards: the homepage has its own section for it.
card: false
order: 6
years: 2026
tagline: Geoff Crammond's The Sentinel, ported to the Apple Lisa.
intro: >-
  The 1986 classic, with the Amiga version's code, the ZX Spectrum version's black-and-white look
  and the BBC Micro's music. Play it in your browser or on a real Lisa 2.
# The hero shows the video when there is one; the image is the social card and the homepage picture.
video:
  youtube: DaEQIPbXOjQ
  title: The Apple Lisa Sentinel
image: /img/lisa-sentinel/title-hero.png
image_alt: The Sentinel's title screen on the Apple Lisa, with the title in large block letters and the Sentinel on its tower
description: The Sentinel for the Apple Lisa. Play it in your browser, or download the floppy for a 1 MiB Lisa 2 with Boot ROM H. Screenshots, system requirements, credits and how the port was made.
version: Beta8.1
released: November 29, 2026
# The same day, for its place in the RSS feed, which has every project with a `released` date.
date: 2026-11-29
play_url: /emu/lisaem/?disk=sentinel
disk:
  url: /downloads/lisa-sentinel/sentinel-lisa-beta8.1.dc42
  name: sentinel-lisa-beta8.1.dc42
  size: 410 KB
  sha256: 2d95cab06cb0314f7d5bec2d465e3ee10164b8da017805c5e55b25bd0a522e84
  sums: /downloads/lisa-sentinel/sentinel-lisa-beta8.1-SHA256SUMS
guide:
  url: /downloads/lisa-sentinel/sentinel-lisa-player-guide.pdf
  size: 35 KB
  preview: img/lisa-sentinel/player-guide.png
# Each file is img/lisa-sentinel/<file>.png (720 x 546, smoothed for the page) and <file>-full.png
# (the raw 720 x 364 framebuffer at 2x horizontal and 3x vertical scale, for the full-size view).
# In the order you play: each caption tells you what to do.
screenshots:
  - file: landscape-0000
    alt: An aerial view of landscape 0000, a checkered landscape under a starry sky
    caption: Start at landscape 0000. Each landscape opens with a view from above; press any key to begin.
  - file: sentinel-scanner
    alt: The Sentinel on its tower at the top of a hill, looking down at you, with the scanner at the top right of the screen full of static
    caption: The scanner at the top right fills with static when the Sentinel sees you. It drains your energy, so get out of its sight or press H to hyperspace.
  - file: overview
    alt: An overview of the whole landscape with its trees, seen from above
    caption: Press M while looking at clear sky to see the whole landscape from above and plan your climb.
  - file: sights
    alt: Two trees on a ridge under a striped sky, with a black cross outlined in white on the trunk of the left one
    caption: Click or press Space for the sights. Aim at the base of a tree and press A to absorb it for energy.
  - file: plain
    alt: A plain of black, white and grey checkered tiles, with trees on the ridge beyond
    caption: Trees, boulders and robots go on flat tiles. Aim at a tile you can see and press T, B or R.
  - file: boulder-robot
    alt: A robot standing on a boulder at the foot of a dark slope, with a tree on the ridge behind it
    caption: Create a robot on a boulder and press Q to transfer into it. From higher up you see more of the landscape.
  - file: absorb
    alt: A robot dissolving into noise next to a tree
    caption: After a transfer, absorb the robot you left behind to get its energy back.
  - file: next-code
    alt: The secret entry code 44881440 for landscape 0002, in block numbers, next to the Sentinel
    caption: After absorbing the Sentinel, create a robot on its tower, transfer into it and hyperspace to win the code for the next landscape.
---
## Play it

### In your browser

[Play The Lisa Sentinel]({{ page.play_url | prepend: site.baseurl }}) in LisaEm Web. Click the screen to use the mouse and keyboard, and press <kbd>Esc</kbd> to release the mouse. On a phone or tablet, use the on-screen buttons.

### On a real Lisa

[Download the disk image]({{ page.disk.url | prepend: site.baseurl }}). Put it on a floppy emulator that takes dc42 images, or write it to a 400K disk with a tool that keeps the sector tags. Then start the Lisa from the floppy drive. No hard disk is needed. The Lisa must have its original display circuitry: the game won't work yet on a Lisa modified for 1:1 square pixels.

### Controls

| Key | What it does |
|---|---|
| <kbd>←</kbd> <kbd>→</kbd> <kbd>↑</kbd> <kbd>↓</kbd> | Look around |
| Click / <kbd>Space</kbd> | Mouse sights / keyboard sights |
| <kbd>A</kbd> | Absorb what's in the sights |
| <kbd>T</kbd> <kbd>B</kbd> <kbd>R</kbd> | Create a tree, boulder or robot (1, 2 or 3 energy) |
| <kbd>Q</kbd> | Transfer into the robot in the sights |
| <kbd>H</kbd> | Hyperspace (3 energy) |
| <kbd>U</kbd> | U-turn |
| <kbd>M</kbd> | Overview of the landscape, while looking at clear sky. <kbd>Return</kbd> goes back. |

Start at landscape 0000. Absorb trees for energy, stack boulders, create robots on higher ground and transfer into them, until you can see the Sentinel's platform. Stay out of its sight while you climb: it drains your energy.

Once you absorb the Sentinel, you can't absorb anything else, so gather the energy you need first. To win, create a robot on its tower, transfer into it and hyperspace. The [player guide]({{ page.guide.url | prepend: site.baseurl }}) has the details and the codes for nine landscapes.

## System requirements

<dl class="spec-list">
    <dt>Computer</dt><dd>Apple Lisa 2 (2/5 or 2/10) with Boot ROM H</dd>
    <dt>Memory</dt><dd>1 MiB</dd>
    <dt>Drive</dt><dd>The built-in 400K floppy drive, or a floppy emulator</dd>
    <dt>Screen</dt><dd>The original 720 &times; 364 display circuitry. Lisas modified for 1:1 square pixels won't work yet</dd>
    <dt>Not supported yet</dt><dd>The Lisa 1 and its Twiggy drives, and the Macintosh XL's 3A ROM</dd>
    <dt>In a browser</dt><dd>Any current desktop or mobile browser</dd>
</dl>

This is a beta. Beta8 was tested on my Lisa 2/5 with a Floppy Emu, and beta8.1 only in emulators so far. If you can try it on another Lisa or from a real floppy, or have any feedback, write to {% include email.html %}.

## Downloads

<ul class="download-list">
    <li>
        <a class="download-list__main" href="{{ page.disk.url | prepend: site.baseurl }}" download>
            <span class="download-list__title">Disk image, {{ page.version | downcase }}</span>
            <span class="download-list__meta">{{ page.disk.name }} &middot; 400K floppy &middot; {{ page.disk.size }}</span>
        </a>
        <p class="download-list__note">SHA-256 <code>{{ page.disk.sha256 }}</code> (<a href="{{ page.disk.sums | prepend: site.baseurl }}">checksum file</a>)</p>
    </li>
    <li class="download-list__with-preview">
        <a class="download-list__main" href="{{ page.guide.url | prepend: site.baseurl }}">
            <span class="download-list__title">Player guide</span>
            <span class="download-list__meta">PDF, one page &middot; {{ page.guide.size }}</span>
        </a>
        <p class="download-list__note">How to play, the controls, and the codes for nine landscapes.</p>
        <img class="download-list__preview" src="{{ page.guide.preview | prepend: '/' | prepend: site.baseurl }}" alt="The one-page player guide" width="424" height="600" loading="lazy">
    </li>
</ul>

## How it was made

The Lisa Sentinel was produced in October and November 2026, using Codex, Claude and a lot of guidance and testing.

The Lisa and the Amiga share a CPU, the Motorola 68000, so the game runs the Amiga version's original code. The drawing, sound, keyboard and mouse code is new, written for the Lisa.

The patterns and screen layouts follow the ZX Spectrum version, redrawn for the Lisa's tall pixels. The music and sound effects are the BBC Micro's, which the Amiga code still carried.

[LisaEm Web](https://github.com/arcanebyte/lisaem/pull/100), the emulator that runs the game on this page, was built to test the port.

## Credits

<dl class="credit-list">
    <dt>The Sentinel</dt><dd>Geoff Crammond, for the BBC Micro (Firebird, 1986). Its sound effects and music play on the Lisa's speaker.</dd>
    <dt>Amiga version</dt><dd>Steve Bak, with audio by David Whittaker (1987). Its 68000 code runs the game on the Lisa.</dd>
    <dt>ZX Spectrum version</dt><dd>Mike Follin at Software Creations, with music by Tim Follin (1987). Its patterns and screens are the model for the Lisa's look.</dd>
    <dt>Apple Lisa port</dt><dd>Codex, Claude &amp; alecu</dd>
    <dt>Lisa bootloader</dt><dd><a href="https://github.com/stepleton/bootloader">Tom Stepleton</a>, who also documented the <a href="https://github.com/stepleton/lisa_io">Lisa's I/O</a></dd>
    <dt>Emulator</dt><dd><a href="https://github.com/rayarachelian/lisaem">LisaEm</a> by Ray Arachelian. LisaEm Web is its WebAssembly port (<a href="https://github.com/alecu/lisaem/tree/web-wasm-port/web">source</a>, GPL v2).</dd>
    <dt>Test harness</dt><dd>The <a href="https://github.com/kstenerud/Musashi">Musashi</a> 68000 emulator, by Karl Stenerud and contributors</dd>
    <dt>References</dt><dd><a href="https://thesentinel.bbcelite.com/">Mark Moxon's annotated BBC Micro source</a> and <a href="https://simonowen.com/spectrum/augmentinel/">Simon Owen's Augmentinel</a></dd>
</dl>

The Sentinel was created by Geoff Crammond and published by Firebird. This is an unofficial, non-commercial port, and the original game remains the property of its rights holders.
