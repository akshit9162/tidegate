"""Generate docs/architecture-{light,dark}.svg. Run: python3 docs/architecture.py"""
from pathlib import Path

THEMES = {
    "light": dict(bg="#ffffff", fg="#1f2328", mu="#59636e", box="#f6f8fa", edge="#d1d9e0",
                  worker="#eef7f2", wedge="#7cc4a2", acc="#1f8a5c", arrow="#59636e"),
    "dark": dict(bg="#0d1117", fg="#e6edf3", mu="#9198a1", box="#151b23", edge="#3d444d",
                 worker="#0f2219", wedge="#2f7d5b", acc="#3fb68b", arrow="#9198a1"),
}
FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif"
MONO = "ui-monospace,SFMono-Regular,Menlo,Consolas,monospace"


def build(t: dict) -> str:
    out: list[str] = []

    def box(x, y, w, h, title, lines=(), fill=None, stroke=None, mono=(), title_color=None):
        out.append(f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="10" fill="{fill or t["box"]}" '
                   f'stroke="{stroke or t["edge"]}" stroke-width="1.5"/>')
        out.append(f'<text x="{x + 14}" y="{y + 24}" font-family="{FONT}" font-size="14" font-weight="600" '
                   f'fill="{title_color or t["fg"]}">{title}</text>')
        for i, line in enumerate(lines):
            fam = MONO if i in mono else FONT
            size = 11.5 if i in mono else 12.5
            out.append(f'<text x="{x + 14}" y="{y + 44 + 18 * i}" font-family="{fam}" font-size="{size}" '
                       f'fill="{t["mu"]}">{line}</text>')

    def arrow(points, label=None, lx=None, ly=None, anchor="middle", both=False):
        d = "M" + " L".join(f"{x} {y}" for x, y in points)
        start = ' marker-start="url(#a0)"' if both else ""
        out.append(f'<path d="{d}" fill="none" stroke="{t["arrow"]}" stroke-width="1.5"{start} marker-end="url(#a1)"/>')
        if label:
            out.append(f'<text x="{lx}" y="{ly}" text-anchor="{anchor}" font-family="{FONT}" font-size="11.5" '
                       f'fill="{t["mu"]}">{label}</text>')

    # Left: where work comes from, and the one person.
    box(24, 54, 200, 92, "You", ["tidegate deploy", "git push tidegate main", "MCP tools"], mono=(0, 1))
    box(24, 176, 200, 92, "Events", ["HTTP endpoints", "schedules", "GitHub webhooks"])
    box(24, 314, 200, 74, "A person", ["reviews only the risky runs"])

    # Centre: the Worker.
    out.append(f'<rect x="300" y="30" width="348" height="372" rx="14" fill="{t["worker"]}" '
               f'stroke="{t["wedge"]}" stroke-width="1.5"/>')
    out.append(f'<text x="318" y="56" font-family="{FONT}" font-size="15" font-weight="700" fill="{t["fg"]}">'
               f'Tidegate <tspan fill="{t["mu"]}" font-weight="400">· one Cloudflare Worker</tspan></text>')
    box(318, 72, 312, 82, "Deploy gate", ["replays recent real inputs on the new and the", "live version; goes live only if no worse"],
        stroke=t["acc"], title_color=t["acc"])
    box(318, 172, 150, 100, "Runs and review", ["queue, flags,", "examples you", "approved"])
    box(480, 172, 150, 100, "Model gateway", ["records every", "model call,", "no SDK needed"])
    box(318, 290, 150, 96, "D1", ["runs, versions,", "secrets (AES-GCM)"])
    box(480, 290, 150, 96, "R2", ["files by sha256,", "call bodies"])

    # Right: where agents run.
    out.append(f'<rect x="750" y="40" width="266" height="190" rx="12" fill="{t["box"]}" stroke="{t["edge"]}" stroke-width="1.5"/>')
    out.append(f'<text x="764" y="64" font-family="{FONT}" font-size="14" font-weight="600" fill="{t["fg"]}">Runner '
               f'<tspan fill="{t["mu"]}" font-weight="400">· anywhere, in Docker</tspan></text>')
    box(766, 82, 234, 132, "Your agent, any language", ["reads $TIDEGATE_INPUT", "writes $TIDEGATE_OUTPUT",
        "calls its model as usual"], mono=(0, 1), fill=t["bg"])
    box(750, 266, 150, 84, "Model provider", ["Anthropic, OpenAI,", "with your key"])
    box(750, 362, 266, 84, "Judge", ["a decision model answers", "typed questions about each run"])

    # Arrows.
    arrow([(224, 100), (318, 108)], "deploy", 262, 94)
    arrow([(224, 222), (318, 222)], "start runs", 262, 214)
    arrow([(318, 250), (262, 250), (262, 350), (224, 350)], "flagged", 256, 300, anchor="end")
    arrow([(750, 112), (630, 112)], "claim, results", 699, 104, both=True)
    arrow([(766, 196), (630, 212)], "model calls", 699, 192)
    arrow([(630, 252), (750, 300)], "forwarded", 700, 262)
    arrow([(985, 230), (985, 362)], "after", 978, 296, anchor="end")
    out.append(f'<text x="978" y="311" text-anchor="end" font-family="{FONT}" font-size="11.5" fill="{t["mu"]}">each run</text>')

    marker = (f'<marker id="a1" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
              f'<path d="M0 0 L10 5 L0 10 z" fill="{t["arrow"]}"/></marker>'
              f'<marker id="a0" viewBox="0 0 10 10" refX="1" refY="5" markerWidth="7" markerHeight="7" orient="auto">'
              f'<path d="M10 0 L0 5 L10 10 z" fill="{t["arrow"]}"/></marker>')
    return (f'<svg xmlns="http://www.w3.org/2000/svg" width="1040" height="460" viewBox="0 0 1040 460" role="img" '
            f'aria-label="Tidegate architecture: deploys and events reach one Cloudflare Worker with the deploy gate, runs, '
            f'a model gateway, D1 and R2; runners anywhere claim runs and execute agents, whose model calls pass through '
            f'the gateway; a judge scores each run and a person sees only flagged runs.">'
            f'<defs>{marker}</defs><rect width="1040" height="460" fill="{t["bg"]}"/>{"".join(out)}</svg>\n')


here = Path(__file__).parent
for name, theme in THEMES.items():
    (here / f"architecture-{name}.svg").write_text(build(theme))
print("wrote docs/architecture-light.svg docs/architecture-dark.svg")
