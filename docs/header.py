"""Generate docs/header-{light,dark}.svg: the tide lock.

Each version is a boat. It enters the lock chamber and the chamber fills toward the live
pool's level. If it gets there (no worse than live), the gate lifts and the boat sails in.
If it stalls short (worse on real inputs), the lamp goes red and the boat backs out.

Needs: pip install fonttools, and Fraunces (OFL, Google Fonts) as a variable TTF:
    FRAUNCES=/path/to/Fraunces[SOFT,WONK,opsz,wght].ttf python3 docs/header.py
"""
import os
from pathlib import Path

from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont

W, H = 1040, 300
LOOP = 14
LIVE, LOW, STALL = 214, 252, 236          # water surface y: live pool, empty chamber, where a worse version stalls
GATE_X, CHAMBER_END = 566, 836
BOAT_IN, BOAT_POOL = 652, 250             # boat x in the chamber, and in the live pool

THEMES = {
    "light": dict(sky0="#f7eedc", sky1="#efdfc2", hill="#e3cba5", hill2="#d6b98e", stone="#c4ab88",
                  stone2="#a88e6b", water="#2f6f74", water2="#3f888a", foam="#cfe6dc", gate="#6a4a33",
                  hull="#e06d4c", hull2="#b9533a", sail="#fffaf0", ink="#1f3b40", mu="#7a6a55",
                  ok="#2f9e62", bad="#d4473a", off="#b8a58a", night=False),
    "dark": dict(sky0="#0c1626", sky1="#13233a", hill="#182a42", hill2="#1f3550", stone="#2c3d52",
                 stone2="#22313f", water="#1b4f5c", water2="#2a6c76", foam="#5d9c9a", gate="#8c6a4c",
                 hull="#e06d4c", hull2="#b9533a", sail="#f1e6cf", ink="#f1e6cf", mu="#9fb0c2",
                 ok="#4cc985", bad="#f0605d", off="#3a4b60", night=True),
}


def load_font():
    path = os.environ.get("FRAUNCES")
    if not path:
        raise SystemExit("set FRAUNCES to the Fraunces variable TTF")
    font = TTFont(path)
    return instantiateVariableFont(font, {"wght": 640, "opsz": 96, "SOFT": 100, "WONK": 1})


FONT = None


def text_path(text: str, size: float, x: float, baseline: float) -> str:
    """Text outlined to one SVG path, so it looks the same everywhere."""
    glyphs, cmap = FONT.getGlyphSet(), FONT.getBestCmap()
    scale = size / FONT["head"].unitsPerEm
    pen = SVGPathPen(glyphs)
    cursor = x
    for ch in text:
        name = cmap.get(ord(ch))
        if name is None:
            continue
        glyphs[name].draw(TransformPen(pen, (scale, 0, 0, -scale, cursor, baseline)))
        cursor += glyphs[name].width * scale
    return pen.getCommands()


def wave(x0: float, x1: float, y: float, amp: float = 2.4, period: float = 36) -> str:
    """A wavy water surface from x0 to x1, closed down to the bottom."""
    d = [f"M{x0} {y}"]
    x, up = x0, True
    while x < x1:
        d.append(f"q{period / 4} {-amp if up else amp} {period / 2} 0")
        x += period / 2
        up = not up
    return " ".join(d) + f" L{x} {H + 80} L{x0} {H + 80} Z"


def boat(t: dict, label: str) -> str:
    return (f'<path d="M-46 -8 L46 -8 L34 10 L-36 10 Z" fill="{t["hull"]}"/>'
            f'<path d="M-46 -8 L46 -8 L44 -4 L-45 -4 Z" fill="{t["hull2"]}"/>'
            f'<rect x="-2" y="-62" width="3" height="54" fill="{t["gate"]}"/>'
            f'<path d="M3 -60 Q30 -36 36 -12 L3 -12 Z" fill="{t["sail"]}"/>'
            f'<path d="M-3 -54 Q-24 -36 -30 -14 L-3 -14 Z" fill="{t["sail"]}" opacity=".85"/>'
            f'<path d="{text_path(label, 13, 7, -27)}" fill="{t["ink"] if not t["night"] else "#1f3b40"}"/>')


def svg(t: dict) -> str:
    p = LOOP / 100

    def pc(sec: float) -> str:
        return f"{sec / p:.2f}%"

    rise_worse, rise_ok = LOW - STALL, LOW - LIVE
    css = f"""
.chamber{{animation:chamber {LOOP}s ease-in-out infinite}}
@keyframes chamber{{0%,{pc(1.6)}{{transform:translateY(0)}}{pc(3.6)},{pc(5.4)}{{transform:translateY(-{rise_worse}px)}}
 {pc(6.2)},{pc(8.6)}{{transform:translateY(0)}}{pc(10.6)},{pc(13.0)}{{transform:translateY(-{rise_ok}px)}}{pc(13.8)},100%{{transform:translateY(0)}}}}
.b14x{{animation:b14x {LOOP}s ease-in-out infinite}}
@keyframes b14x{{0%{{transform:translateX({W + 60 - BOAT_IN}px)}}{pc(1.6)},{pc(5.6)}{{transform:translateX(0)}}{pc(7.0)},100%{{transform:translateX({W + 60 - BOAT_IN}px)}}}}
.b15x{{animation:b15x {LOOP}s ease-in-out infinite}}
@keyframes b15x{{0%,{pc(7.0)}{{transform:translateX({W + 60 - BOAT_IN}px)}}{pc(8.6)},{pc(11.0)}{{transform:translateX(0)}}
 {pc(12.8)}{{transform:translateX(-{BOAT_IN - BOAT_POOL}px);opacity:1}}{pc(13.6)},100%{{transform:translateX(-{BOAT_IN - BOAT_POOL}px);opacity:0}}}}
.b15y{{animation:b15y {LOOP}s ease-in-out infinite}}
@keyframes b15y{{0%,{pc(8.6)}{{transform:translateY(0)}}{pc(10.6)},100%{{transform:translateY(-{rise_ok}px)}}}}
.gate{{animation:gate {LOOP}s ease-in-out infinite}}
@keyframes gate{{0%,{pc(10.7)}{{transform:translateY(0)}}{pc(11.1)},{pc(12.6)}{{transform:translateY(-96px)}}{pc(13.0)},100%{{transform:translateY(0)}}}}
.lamp{{fill:{t['off']};animation:lamp {LOOP}s linear infinite}}
@keyframes lamp{{0%,{pc(3.6)}{{fill:{t['off']}}}{pc(3.7)},{pc(5.6)}{{fill:{t['bad']}}}{pc(5.7)},{pc(10.6)}{{fill:{t['off']}}}
 {pc(10.7)},{pc(12.8)}{{fill:{t['ok']}}}{pc(12.9)},100%{{fill:{t['off']}}}}}
.swell{{animation:swell 3.6s ease-in-out infinite alternate}}
@keyframes swell{{from{{transform:translateX(0)}}to{{transform:translateX(-18px)}}}}
.twinkle{{animation:twinkle 5s ease-in-out infinite alternate}}
@keyframes twinkle{{from{{opacity:.25}}to{{opacity:.9}}}}
@media (prefers-reduced-motion:reduce){{.chamber,.b14x,.b15x,.b15y,.gate,.lamp,.swell,.twinkle{{animation:none}}
 .b14x{{transform:translateX({W + 60 - BOAT_IN}px)}}.b15x{{transform:translateX(0)}}.b15y,.chamber{{transform:translateY(-{rise_ok}px)}}}}
"""
    sky = (f'<linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="{t["sky0"]}"/>'
           f'<stop offset="1" stop-color="{t["sky1"]}"/></linearGradient>')
    stars = ""
    if t["night"]:
        pts = [(612, 40), (690, 26), (760, 58), (842, 34), (905, 70), (958, 30), (700, 88), (990, 96), (548, 64), (870, 110)]
        stars = "".join(f'<circle class="twinkle" style="animation-delay:{i * .6:.1f}s" cx="{x}" cy="{y}" r="1.4" fill="{t["ink"]}"/>'
                        for i, (x, y) in enumerate(pts))
        celestial = f'<circle cx="930" cy="62" r="20" fill="{t["ink"]}"/><circle cx="939" cy="56" r="18" fill="{t["sky0"]}"/>'
    else:
        celestial = f'<circle cx="930" cy="66" r="26" fill="#f3c977" opacity=".9"/>'

    hills = (f'<path d="M0 196 C120 150 220 176 330 160 C450 142 520 182 640 166 C760 150 860 176 1040 150 L1040 {H} L0 {H} Z" fill="{t["hill"]}"/>'
             f'<path d="M0 208 C160 186 260 204 400 192 C560 178 700 206 860 190 C950 182 1000 190 1040 186 L1040 {H} L0 {H} Z" fill="{t["hill2"]}"/>')

    # Stone: the live pool's floor, the chamber walls, and the lower channel.
    stone = (f'<rect x="0" y="{LIVE + 34}" width="{GATE_X}" height="{H}" fill="{t["stone2"]}"/>'
             f'<rect x="{GATE_X - 10}" y="{LIVE - 18}" width="22" height="{H}" fill="{t["stone"]}"/>'
             f'<rect x="{CHAMBER_END - 6}" y="{LIVE - 10}" width="18" height="{H}" fill="{t["stone"]}"/>'
             f'<rect x="{GATE_X}" y="{LOW + 30}" width="{W - GATE_X}" height="{H}" fill="{t["stone2"]}"/>')
    live_water = (f'<g clip-path="url(#poolclip)"><path class="swell" d="{wave(-40, GATE_X + 40, LIVE)}" fill="{t["water"]}"/>'
                  f'<path class="swell" style="animation-delay:-1.8s" d="{wave(-40, GATE_X + 40, LIVE + 6, 1.6, 52)}" fill="{t["water2"]}" opacity=".55"/></g>')
    chamber = (f'<g clip-path="url(#chclip)"><g class="chamber"><path class="swell" d="{wave(GATE_X - 30, CHAMBER_END + 30, LOW)}" fill="{t["water"]}"/>'
               f'<path class="swell" style="animation-delay:-1.2s" d="{wave(GATE_X - 30, CHAMBER_END + 30, LOW + 6, 1.6, 52)}" fill="{t["water2"]}" opacity=".55"/></g></g>')
    channel = (f'<g clip-path="url(#chanclip)"><path class="swell" d="{wave(CHAMBER_END - 20, W + 40, LOW)}" fill="{t["water"]}"/>'
               f'<path class="swell" style="animation-delay:-2.4s" d="{wave(CHAMBER_END - 20, W + 40, LOW + 6, 1.6, 52)}" fill="{t["water2"]}" opacity=".55"/></g>')
    clips = (f'<clipPath id="poolclip"><rect x="0" y="0" width="{GATE_X - 10}" height="{LIVE + 34}"/></clipPath>'
             f'<clipPath id="chclip"><rect x="{GATE_X + 12}" y="0" width="{CHAMBER_END - GATE_X - 18}" height="{LOW + 30}"/></clipPath>'
             f'<clipPath id="chanclip"><rect x="{CHAMBER_END + 12}" y="0" width="{W}" height="{LOW + 30}"/></clipPath>')

    # Live level marked on the far wall, so you can see how close the chamber gets.
    mark = (f'<line x1="{GATE_X + 14}" y1="{LIVE}" x2="{CHAMBER_END - 8}" y2="{LIVE}" stroke="{t["mu"]}" stroke-width="1.2" stroke-dasharray="3 5"/>'
            f'<path d="{text_path("live level", 12, CHAMBER_END - 74, LIVE - 6)}" fill="{t["mu"]}"/>')
    gate = (f'<g class="gate"><rect x="{GATE_X - 5}" y="{LIVE - 14}" width="12" height="{LOW - LIVE + 46}" rx="2" fill="{t["gate"]}"/>'
            f'<line x1="{GATE_X - 5}" y1="{LIVE + 6}" x2="{GATE_X + 7}" y2="{LIVE + 6}" stroke="{t["stone2"]}" stroke-width="2"/>'
            f'<line x1="{GATE_X - 5}" y1="{LIVE + 30}" x2="{GATE_X + 7}" y2="{LIVE + 30}" stroke="{t["stone2"]}" stroke-width="2"/></g>'
            f'<rect x="{GATE_X - 14}" y="{LIVE - 84}" width="30" height="8" rx="2" fill="{t["stone"]}"/>'
            f'<rect x="{GATE_X - 12}" y="{LIVE - 78}" width="4" height="62" fill="{t["stone"]}"/>'
            f'<rect x="{GATE_X + 10}" y="{LIVE - 78}" width="4" height="62" fill="{t["stone"]}"/>'
            f'<rect x="{GATE_X - 44}" y="{LIVE - 52}" width="3" height="86" fill="{t["stone"]}"/>'
            f'<circle class="lamp" cx="{GATE_X - 42.5}" cy="{LIVE - 58}" r="7"/>')

    boats = (f'<g class="b14x"><g transform="translate({BOAT_IN} {LOW - 2})"><g class="chamber">{boat(t, "v14")}</g></g></g>'
             f'<g class="b15x"><g transform="translate({BOAT_IN} {LOW - 2})"><g class="b15y">{boat(t, "v15")}</g></g></g>')
    moored = f'<g transform="translate(128 {LIVE - 2})" opacity=".9">{boat(t, "v13")}</g>'

    title = f'<path d="{text_path("Tidegate", 64, 48, 92)}" fill="{t["ink"]}"/>'
    tag = f'<path d="{text_path("A worse agent can’t go live.", 21, 51, 128)}" fill="{t["mu"]}"/>'

    return f"""<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" viewBox="0 0 {W} {H}" role="img" aria-label="Tidegate. A worse agent can't go live. A canal lock: version 14 cannot fill the lock to the live level and backs out; version 15 reaches it, the gate lifts and it sails into the live pool.">
<defs>{sky}{clips}</defs>
<style>{css}</style>
<rect width="{W}" height="{H}" fill="url(#sky)"/>
{celestial}{stars}{hills}
{stone}{live_water}{moored}{chamber}{channel}{mark}
{gate}
{boats}
{title}{tag}
</svg>
"""


FONT = load_font()
here = Path(__file__).parent
for name, theme in THEMES.items():
    (here / f"header-{name}.svg").write_text(svg(theme))
print("wrote docs/header-light.svg docs/header-dark.svg")
