"""Fills the A0 project poster template for KAPtan.

Usage: poster.py template.pptx media_dir out.pptx

The template's own page, header box, university logo, five numbered boxes and team box are
kept in place; its placeholder texts are replaced and the content is drawn inside the boxes.
All coordinates are inches on the 33.11 x 46.81 in page.
"""
import copy
import io
import os
import sys

import qrcode
from lxml import etree
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.util import Inches, Pt

TEMPLATE, MEDIA, OUT = sys.argv[1:4]
SITE = "https://kaptan-seng429.vercel.app"

NAVY, NAVY2, PAPER, WHITE = "0B1530", "16234A", "F6F1E7", "FFFFFF"
RED, BRASS, BRASSD, TINT = "E8452C", "E2B45A", "9A5F17", "FBF0D9"
INK, MUTED, DIM, CONN, LINE = "0F1B33", "55607A", "C9D1E6", "7F8AA3", "DDD5C4"
HEAD, BODY, NUM = "Georgia", "Calibri", "Bodoni MT"
A = "http://schemas.openxmlformats.org/drawingml/2006/main"

prs = Presentation(TEMPLATE)
slide = prs.slides[0]
shapes = slide.shapes
rgb = RGBColor.from_string
media = lambda name: os.path.join(MEDIA, name)


# ---- drawing helpers ---------------------------------------------------------------
def style(shape, fill=None, line=None, width=1.5, dash=False):
    if fill is None:
        shape.fill.background()
    else:
        shape.fill.solid()
        shape.fill.fore_color.rgb = rgb(fill)
    if line is None:
        shape.line.fill.background()
    else:
        shape.line.color.rgb = rgb(line)
        shape.line.width = Pt(width)
        if dash:
            shape.line.dash_style = 4
    shape.shadow.inherit = False
    return shape


def shadow(shape, blur=0.42, dist=0.12, alpha=20):
    """A soft drop shadow, so a light box reads as a sheet lying on the chart."""
    sp = shape._element.spPr
    for old in sp.findall(f"{{{A}}}effectLst"):
        sp.remove(old)
    sp.append(etree.fromstring(
        f'<a:effectLst xmlns:a="{A}"><a:outerShdw blurRad="{int(blur * 914400)}" dist="{int(dist * 914400)}" dir="5400000" algn="t" rotWithShape="0">'
        f'<a:srgbClr val="{NAVY}"><a:alpha val="{alpha * 1000}"/></a:srgbClr></a:outerShdw></a:effectLst>'))
    return shape


def rect(x, y, w, h, fill=WHITE, line=None, width=1.5, radius=None, dash=False):
    kind = MSO_SHAPE.RECTANGLE if radius is None else MSO_SHAPE.ROUNDED_RECTANGLE
    sh = shapes.add_shape(kind, Inches(x), Inches(y), Inches(w), Inches(h))
    if radius is not None:
        sh.adjustments[0] = min(0.5, radius / min(w, h))
    return style(sh, fill, line, width, dash)


def oval(x, y, d, fill=RED, line=None, width=1.5):
    return style(shapes.add_shape(MSO_SHAPE.OVAL, Inches(x), Inches(y), Inches(d), Inches(d)), fill, line, width)


def rule(x1, y1, x2, y2, color=CONN, width=4, dash=False, arrow=False):
    ln = shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    ln.line.color.rgb = rgb(color)
    ln.line.width = Pt(width)
    if dash:
        ln.line.dash_style = 4
    if arrow:
        ln.line._get_or_add_ln().append(etree.fromstring(f'<a:tailEnd xmlns:a="{A}" type="triangle" w="med" len="med"/>'))
    return ln


def pic(name, x, y, w, h=None, alt=None):
    p = shapes.add_picture(media(name), Inches(x), Inches(y), Inches(w), None if h is None else Inches(h))
    if alt:
        p._element.nvPicPr.cNvPr.set("descr", alt)
    return p


def write(frame, runs, size, color=INK, bold=False, italic=False, font=BODY, align="left", anchor="top", space=None, leading=None):
    """runs: a string, or a list of paragraphs; a paragraph is a string or a list of (text, overrides)."""
    frame.word_wrap = True
    for side in ("margin_left", "margin_right", "margin_top", "margin_bottom"):
        setattr(frame, side, 0)
    frame.vertical_anchor = {"top": MSO_ANCHOR.TOP, "middle": MSO_ANCHOR.MIDDLE, "bottom": MSO_ANCHOR.BOTTOM}[anchor]
    paragraphs = runs if isinstance(runs, list) else [runs]
    for i, para in enumerate(paragraphs):
        p = frame.paragraphs[0] if i == 0 else frame.add_paragraph()
        p.alignment = {"left": PP_ALIGN.LEFT, "center": PP_ALIGN.CENTER, "right": PP_ALIGN.RIGHT}[align]
        if leading:
            p.line_spacing = leading
        for piece in (para if isinstance(para, list) else [(para, {})]):
            text_, o = piece if isinstance(piece, tuple) else (piece, {})
            r = p.add_run()
            r.text = text_
            f = r.font
            f.name = o.get("font", font)
            f.size = Pt(o.get("size", size))
            f.bold = o.get("bold", bold)
            f.italic = o.get("italic", italic)
            f.color.rgb = rgb(o.get("color", color))
            r._r.get_or_add_rPr().set("lang", "en-US")
            sp = o.get("space", space)
            if sp:
                r._r.get_or_add_rPr().set("spc", str(int(sp * 100)))


def text(x, y, w, h, runs, size, **kw):
    tb = shapes.add_textbox(Inches(x), Inches(y), Inches(w), Inches(h))
    write(tb.text_frame, runs, size, **kw)
    return tb


def label(x, y, w, t, dark=False):
    return text(x, y, w, 0.5, t, 24, color=BRASS if dark else BRASSD, bold=True, space=2.2)


def badge(x, y, d, n, fill=RED, size=24, color=WHITE):
    sh = oval(x, y, d, fill)
    write(sh.text_frame, str(n), size, color=color, bold=True, align="center", anchor="middle")
    return sh


def window(x, y, w, h, title):
    shadow(rect(x - 0.12, y - 0.55, w + 0.24, h + 0.67, NAVY, None, radius=0.16), 0.3, 0.1, 30)
    for i, c in enumerate([RED, BRASS, CONN]):
        oval(x + 0.1 + i * 0.28, y - 0.37, 0.17, c)
    text(x + 1.0, y - 0.51, w - 1.1, 0.42, title, 20, color="A3ACC4")


# ---- the template's own shapes -------------------------------------------------------
by_pos = {}
for sh in list(shapes):
    by_pos[(round(sh.left / 914400, 2), round(sh.top / 914400, 2))] = sh
    # placeholder boxes for logo and photos, and a stray outline text box: not part of the poster
    if sh.name.startswith("Rectangle ") or sh.name == "TextBox 9":
        sh._element.getparent().remove(sh._element)
header, team_box, logo = by_pos[(0.79, 0.79)], by_pos[(16.56, 40.0)], by_pos[(1.27, 1.26)]
BOXES = {1: by_pos[(0.79, 7.39)], 2: by_pos[(0.79, 17.61)], 3: by_pos[(0.79, 31.51)], 4: by_pos[(17.11, 7.39)], 5: by_pos[(17.11, 24.15)]}
DARK = {5}
team_box.left, team_box.top, team_box.width, team_box.height = Inches(17.11), Inches(39.62), Inches(15.21), Inches(6.05)
for no, sh in [(0, header), (9, team_box), *BOXES.items()]:
    sh.text_frame.clear()
    shadow(style(sh, NAVY if no in (0, 5) else WHITE, None), alpha=30 if no in (0, 5) else 18)
slide.background.fill.solid()
slide.background.fill.fore_color.rgb = rgb(PAPER)
for c in (pic("chart.png", -9, 22.5, 46.0, 25.9), pic("chart.png", -6, -2, 46.0, 25.9)):   # the chart lies behind everything
    c._element.getparent().remove(c._element)
    slide.shapes._spTree.insert(2, c._element)


def heading(no, title, sub=None, dark=False, tail=None):
    """The template's numbered heading, restyled. Returns the content origin and width."""
    b = BOXES[no]
    x, y, w = b.left / 914400, b.top / 914400, b.width / 914400
    d = oval(x + 0.6, y + 0.45, 1.1, None, RED, 4.5)
    write(d.text_frame, str(no), 44, color=WHITE if dark else INK, font=NUM, align="center", anchor="middle")
    text(x + 2.0, y + 0.45, w - 2.5, 1.1, [[(title, {}), (" " + tail, {"font": NUM}) if tail else ("", {}), ("   " + sub, {"size": 28, "bold": False, "color": DIM if dark else MUTED, "font": BODY}) if sub else ("", {})]],
         52, font=HEAD, bold=True, anchor="middle", color=WHITE if dark else INK)
    return x + 0.6, y + 2.0, w - 1.2


# =============================================================================
# Header: the hero
# =============================================================================
pic("p_header.png", 0.79, 0.79, 31.52, 5.69, alt="A compass rose on a navy ground. Decoration.")
oval(1.43, 1.27, 4.74, None, BRASS, 1.5)
oval(1.55, 1.39, 4.5, WHITE)
logo.left, logo.top, logo.width, logo.height = Inches(1.7), Inches(1.54), Inches(4.2), Inches(4.2)
logo._element.getparent().append(logo._element)          # the university logo sits on its white disc
text(6.8, 0.42, 19.5, 4.1, [[("KAPtan", {}), (".", {"color": RED})]], 250, font=NUM, color=PAPER, anchor="middle", space=-4)
text(6.95, 4.12, 19.5, 0.8, "Explainable decision support for KAP disclosures", 44, font=HEAD, italic=True, color=PAPER)
text(6.95, 5.0, 19.8, 0.5, [[("Project Team:  ", {"bold": True, "color": WHITE}), ("Cem Özal · Gizem Fatma Kılıç · Ecem Tüysüz · Emre Kurubaş", {})]], 26, color=DIM)
text(6.95, 5.52, 19.8, 0.5, [[("Project Advisor:  ", {"bold": True, "color": WHITE}), ("Dr. Bilgin Avenoğlu", {}), ("     Course:  ", {"bold": True, "color": WHITE}),
                               ("SENG 429, Çankaya University", {}), ("     Partner Organisation:  ", {"bold": True, "color": WHITE}), ("None", {})]], 26, color=DIM)
rect(27.75, 1.05, 3.9, 3.9, WHITE, None, radius=0.22)
qr = qrcode.QRCode(border=1, box_size=20, error_correction=qrcode.constants.ERROR_CORRECT_M)
qr.add_data(SITE)
qr.make()
buf = io.BytesIO()
qr.make_image(fill_color="#" + NAVY, back_color="#" + WHITE).save(buf, "PNG")
buf.seek(0)
q = shapes.add_picture(buf, Inches(28.0), Inches(1.3), Inches(3.4))
q._element.nvPicPr.cNvPr.set("descr", "QR code to the live system: kaptan-seng429.vercel.app")
text(26.85, 5.08, 5.7, 0.45, "kaptan-seng429.vercel.app", 25, color=WHITE, bold=True, align="center")
text(26.85, 5.55, 5.7, 0.42, "live system: scan the code", 22, color=BRASS, align="center")

# =============================================================================
# 1  Kuruluş hakkında
# =============================================================================
x, y, w = heading(1, "About the organisation")
text(x, y, w, 2.0, [[("The project has no partner organisation. Four students built KAPtan at the ", {}), ("Çankaya University Department of Software Engineering", {"bold": True}),
                     (", in the SENG 429 course. Target user: an individual investor who follows KAP disclosures.", {})]], 30, leading=1.06)
label(x, y + 2.2, w, "THE COURSE OF THE TERM")
stops = [("1 OCT", "first commit"), ("30 OCT", "first live run"), ("7 DEC", "progress review"), ("14 DEC", "first live proposal"), ("21 DEC", "final presentation")]
ry, x0, x1 = y + 3.45, x + 1.1, x + w - 1.2
rule(x0, ry, x1, ry, RED, 6, dash=True)
for i, (date, what) in enumerate(stops):
    cx, last = x0 + i * (x1 - x0) / 4, i == 4
    oval(cx - 0.24, ry - 0.24, 0.48, RED if last else WHITE, RED if last else INK, 4.5)
    text(cx - 1.5, ry + 0.38, 3.0, 0.48, date, 28, color=RED if last else BRASSD, bold=True, space=2, align="center")
    text(cx - 1.6, ry + 0.88, 3.2, 0.5, what, 24, bold=last, align="center")
pic("boat.png", x1 - 0.65, ry - 1.4, 1.3, alt="The paper boat at the end of the course")
label(x, y + 5.02, w, "TECHNOLOGIES USED")
rows = [[("Python 3.11", 0), ("LangGraph", 0), ("FastAPI", 0), ("PostgreSQL 16 + pgvector", 0), ("Redis", 0)],
        [("Next.js 16 / React 19", 0), ("Docker Compose", 0), ("Gemini", 1), ("DeepSeek", 1), ("Groq", 1)]]
rule(x, y + 4.85, x + w, y + 4.85, LINE, 2)
from PIL import ImageFont
FNT = {b_: ImageFont.truetype("C:/Windows/Fonts/calibrib.ttf" if b_ else "C:/Windows/Fonts/calibri.ttf", 220) for b_ in (0, 1)}
for r, row in enumerate(rows):                       # each row is spread to end exactly on the right margin
    widths = [FNT[model].getlength(t) / 720 + 0.62 for t, model in row]
    gap_, px = (w - sum(widths)) / (len(row) - 1), x
    for (t, model), pw_ in zip(row, widths):
        p = rect(px, y + 5.52 + r * 0.72, pw_, 0.58, TINT if model else WHITE, BRASSD if model else INK, 2, radius=0.29)
        write(p.text_frame, t, 22, bold=bool(model), align="center", anchor="middle")
        px += pw_ + gap_

# =============================================================================
# 2  Projenin konusu ve amacı
# =============================================================================
b = BOXES[2]
bx, by, bw = b.left / 914400, b.top / 914400, b.width / 914400
rect(bx, by, bw, 5.75, NAVY, None)
x, y, w = heading(2, "Subject and aim of the project", dark=True)
text(x - 0.08, by + 1.75, 9.0, 3.3, "140,000", 190, font=NUM, color=PAPER, anchor="middle")
rect(x + 8.85, by + 2.25, 0.05, 2.6, RED, None)
label(x + 9.15, by + 2.15, 4.6, "THE PROBLEM", dark=True)
text(x + 9.15, by + 2.7, 4.85, 2.7, "disclosures are published on KAP (the Public Disclosure Platform) in a year*. Nobody can read them all, and most do not matter.", 26, color=DIM, leading=1.03)
label(x, by + 6.1, w, "THE AIM")
text(x, by + 6.6, w, 1.5, [[("KAPtan reads these disclosures, finds the ones that matter for buying a share and ", {}), ("shows why they matter, with the source.", {"bold": True}),
                            (" Rules, not the model, build the proposal; the user has the last word. Not investment advice.", {"color": MUTED})]], 30, leading=1.06)
cw, gap, cy, ch = (w - 0.6) / 3, 0.3, by + 8.3, 4.2
cards = [("ic_read.png", "The model reads", "Six agents classify the disclosure, extract the figures, find similar events and challenge the result.", "Code recomputes amounts and ratios.", NAVY),
         ("ic_rules.png", "Rules decide", "Checks written in code build the proposal; the risk gate limits the amount and the price.", "The risk gate can never enlarge a proposal.", NAVY),
         ("ic_approve.png", "A human approves", "Every proposal waits for the user’s approval. The user places the order with their own broker.", "No order is sent automatically.", RED)]
for j, (icon, h1, body, foot, top) in enumerate(cards):
    cx = x + j * (cw + gap)
    rect(cx, cy, cw, ch, PAPER, None, radius=0.18)
    rect(cx, cy, cw, 1.35, top, None, radius=0.18)
    rect(cx, cy + 0.7, cw, 0.65, top, None)
    oval(cx + 0.25, cy + 0.2, 0.95, WHITE)
    pic(icon, cx + 0.25, cy + 0.2, 0.95)
    text(cx + 1.4, cy + 0.1, cw - 1.55, 1.15, h1, 28, font=HEAD, bold=True, color=WHITE, anchor="middle", leading=0.95)
    text(cx + 0.3, cy + 1.55, cw - 0.6, 1.8, body, 23, leading=1.03)
    rule(cx + 0.3, cy + 3.28, cx + cw - 0.3, cy + 3.28, LINE, 1.5)
    text(cx + 0.3, cy + 3.36, cw - 0.45, 0.75, foot, 22, color=RED if j == 2 else BRASSD, bold=True, anchor="bottom", leading=1.0)

# =============================================================================
# 3  Yapılan çalışmalar 1: mimari, kurallar, kanıt
# =============================================================================
x, y, w = heading(3, "Work done", "architecture, rules, evidence", tail="1")
rect(x - 0.3, y + 0.62, w + 0.6, 5.3, PAPER, None, radius=0.2)
label(x, y, 9, "HOW DOES A DISCLOSURE BECOME A PROPOSAL?")
KIND = {"agent": (BRASS, None, INK, True), "code": (WHITE, INK, INK, False), "human": (RED, None, WHITE, True)}
for i, (kind, t) in enumerate([("agent", "Agent"), ("code", "Code"), ("human", "User")]):
    lx = x + [9.4, 10.95, 12.3][i]
    f, ln, _, _ = KIND[kind]
    rect(lx, y + 0.06, 0.5, 0.34, f, ln, 2, radius=0.17)
    text(lx + 0.62, y, 2.0, 0.46, t, 22, color=MUTED, anchor="middle")
pw, ph, pitch = 2.26, 0.92, 2.35
cols = [x + i * pitch for i in range(6)]
ya, yb, elbow = y + 2.4, y + 5.1, y + 4.02
trio = [ya - 1.04, ya, ya + 1.04]
for i in (0, 1, 4):
    rule(cols[i] + pw, ya, cols[i + 1], ya, arrow=True)
for ty in trio:
    rule(cols[2] + pw, ya, cols[3], ty)
    rule(cols[3] + pw, ty, cols[4], ya, arrow=True)
sx, kx = cols[5] + pw / 2, x - 0.14
rule(sx, ya + ph / 2, sx, elbow, dash=True)
rule(kx, elbow, sx, elbow, dash=True)
rule(kx, elbow, kx, yb, dash=True)
rule(kx, yb, cols[0], yb, dash=True)
for i in range(5):
    rule(cols[i] + pw, yb, cols[i + 1], yb, arrow=True)


def node(col, cy_, t, kind, h=ph):
    f, ln, color, bold = KIND[kind]
    sh = rect(col, cy_ - h / 2, pw, h, f, ln, 2.5, radius=h / 2)
    write(sh.text_frame, t, 22, color=color, bold=bold, align="center", anchor="middle")


text(x, ya - 1.5, 5, 0.42, "Examining the disclosure", 22, color=MUTED, italic=True)
node(cols[0], ya, "KAP", "code")
node(cols[1], ya, "Pre-filter", "code")
node(cols[2], ya, "Classifier", "agent")
for ty, t in zip(trio, ["Reader", "Materiality", "Evidence (RAG)"]):
    node(cols[3], ty, t, "agent", h=0.84)
node(cols[4], ya, "Merge", "code")
node(cols[5], ya, "Skeptic", "agent")
text(x + 0.1, elbow + 0.12, 5, 0.42, "Evaluating the proposal", 22, color=MUTED, italic=True)
for col, (t, kind) in zip(cols, [("Rule engine", "code"), ("Compliance", "agent"), ("Risk gate", "code"), ("User approval", "human"), ("Order ticket", "code"), ("Audit log", "code")]):
    node(col, yb, t, kind)
text(x, yb + 0.9, w, 0.5, "A 17-step LangGraph flow (diagram simplified); 6 steps are agents calling a language model.", 24, color=MUTED)

label(x, y + 6.55, w, "RULES ARE WRITTEN IN CODE, NOT LEFT TO THE MODEL")
for j, (code, name, checks) in enumerate([("E1", "Share buyback", "size, execution"), ("E2", "Insider buying", "role, amount"),
                                          ("E3", "New contract", "size, binding"), ("E4", "Earnings", "surprise, cash")]):
    ew = (w - 0.6) / 4
    ex, ey = x + j * (ew + 0.2), y + 7.08
    rect(ex, ey, ew, 1.5, NAVY, None, radius=0.16)
    text(ex + 0.22, ey + 0.08, 1.1, 0.8, code, 40, font=NUM, color=BRASS, anchor="middle")
    text(ex + 1.25, ey + 0.1, ew - 1.35, 0.78, name, 22, bold=True, color=WHITE, anchor="middle", leading=0.95)
    text(ex + 0.25, ey + 0.92, ew - 0.4, 0.45, checks, 20, color=DIM)
text(x, y + 8.75, w, 0.9, [[("14 event rules, 14 risk rules", {"bold": True}), (" and shared checks. Every proposal passes three questions: did the news leak beforehand, is the gain ≥ 1.5 × the cost, "
                                                                                  "are there at least 5 similar events?", {})]], 24, leading=1.04)

b3 = BOXES[3]
rect(b3.left / 914400, y + 9.72, b3.width / 914400, b3.top / 914400 + b3.height / 914400 - y - 9.72, NAVY, None)
label(x, y + 9.98, w, "EVIDENCE COMES FROM THE PAST, NEVER THE FUTURE", dark=True)
text(x, y + 10.5, 6.5, 1.3, [[("Three knowledge bases", {"bold": True, "color": WHITE}), (" (an archive of 350,185 disclosures, event memory, CMB communiqués) are searched with one hybrid search.", {})]], 23, color=DIM, leading=1.03)
ty, tx0, tx1 = y + 11.15, x + 7.1, x + w
rule(tx0, ty, tx1, ty, PAPER, 3)
for j in range(8):
    rect(tx0 + 0.2 + j * 0.5, ty - 0.52, 0.32, 0.42, BRASS, None, radius=0.05)
for j in range(4):
    rect(tx0 + 4.95 + j * 0.5, ty - 0.52, 0.32, 0.42, None, DIM, 2, radius=0.05, dash=True)
rule(tx0 + 4.52, ty - 0.85, tx0 + 4.52, ty + 0.3, RED, 5)
text(tx0 + 3.2, ty - 1.3, 2.64, 0.42, "proposal time", 22, bold=True, color=RED, align="center")
text(tx0, ty + 0.15, 4.3, 0.42, "before: searched", 22, color=DIM)
text(tx0 + 4.75, ty + 0.15, tx1 - tx0 - 4.75, 0.42, "after: hidden", 22, color=DIM, align="right")

# =============================================================================
# 4  Yapılan çalışmalar 2: ürün ve güvenlik
# =============================================================================
x, y, w = heading(4, "Work done", "product and security", tail="2")
label(x, y, w, "PANEL: EVERY PROPOSAL WITH ITS REASON, IN PLAIN WORDS")
nw, ny = 7.45, y + 1.3
nh, k = nw * 2750 / 2600, nw / 1229
window(x + 0.12, ny, nw, nh, "proposal page  ·  Why?")
pic("t_neden.png", x + 0.12, ny, nw, nh, alt="Proposal page, in Turkish: the large word AL (BUY), the reason sentence for Koru Çelik, what the company announced, how similar cases turned out and the amount box. Fictional scenario.")
hx, hw = x + 8.15, w - 8.15 - 0.12
hh = hw * 886 / 1440
window(hx, ny, hw, hh, "home page")
home = pic("t_home.png", hx, ny, hw, hw * 900 / 1440, alt="KAPtan panel home page, in Turkish: the headline You have 6 decisions today and the next proposal. Fictional scenario.")
home.crop_bottom, home.height = 14 / 900, Inches(hh)
callouts = [((22, 100), "One-word proposal", "AL (BUY), the reason right below"),
            ((22, 470), "What was announced?", "a quote and the threshold sought"),
            ((22, 830), "Similar cases", "how past similar events turned out"),
            ((745, 430), "Amount and approval", "Approve or Skip; opens an order ticket only")]
for j, ((px_, py_), h1, body) in enumerate(callouts):
    badge(x + 0.12 + px_ * k - 0.33, ny + py_ * k - 0.33, 0.66, j + 1, size=24)
    ly = ny + hh + 0.5 + j * 1.0
    badge(hx - 0.1, ly, 0.66, j + 1, size=24)
    text(hx + 0.75, ly - 0.1, w - 8.15 - 0.75, 1.05, [[(h1, {"bold": True, "size": 26})], [(body, {"color": MUTED})]], 21, leading=0.98)

zy = y + 9.6
label(x, zy, 6.2, "7 STAGES IN THE SIMULATION")
for j, t in enumerate(["Disclosure received", "Content read and screened", "LLM analysis", "Facts merged", "Rules evaluated", "Decision built", "Human approval"]):
    yy = zy + 0.6 + j * 0.47
    badge(x, yy, 0.42, j + 1, RED if j == 6 else NAVY, 20)
    text(x + 0.62, yy - 0.02, 5.0, 0.46, t, 23, bold=j == 6, anchor="middle")
gx, gw, gh = x + 5.7, w - 5.7, 3.8
rect(gx, zy, gw, gh, NAVY, None, radius=0.2)
label(gx + 0.35, zy + 0.25, 3.0, "SECURITY", dark=True)
text(gx + 0.35, zy + 0.75, 3.2, 1.35, "35 / 35", 72, color=WHITE, font=NUM, anchor="middle")
text(gx + 0.35, zy + 2.2, 2.75, 1.4, "attack texts with hidden instructions blocked by the code layers", 22, color=DIM, leading=1.0)
rule(gx + 3.2, zy + 0.35, gx + 3.2, zy + gh - 0.35, NAVY2, 3)
text(gx + 3.45, zy + 0.3, gw - 3.7, 1.6, [[("If a model does not answer", {"bold": True, "color": BRASS, "size": 22})], [("Gemini → DeepSeek → Groq", {"bold": True, "color": WHITE})],
                                          [("if none answers, no proposal is made", {})]], 21, color=DIM, leading=1.0)
text(gx + 3.45, zy + 1.98, gw - 3.7, 1.6, [[("3 layers against hidden instructions", {"bold": True, "color": BRASS, "size": 22})], [("pattern rules, guard model, compliance agent", {"color": WHITE})],
                                          [("even if all three miss, the model cannot place an order", {})]], 21, color=DIM, leading=1.0)

# =============================================================================
# 5  Sonuçlar
# =============================================================================
b = BOXES[5]
bx, by, bw, bh_ = b.left / 914400, b.top / 914400, b.width / 914400, b.height / 914400
x, y, w = heading(5, "Results", dark=True)
label(x, y - 0.1, w, "LIVE USE, 30 OCTOBER – 16 DECEMBER 2026", dark=True)
text(x - 0.05, y + 0.3, 5.4, 1.6, "1,325", 104, font=NUM, color=PAPER, anchor="middle")
text(x + 5.5, y + 0.3, w - 5.5, 1.6, [[("disclosures entered the system.", {"size": 32, "color": WHITE})], [("Each dot is one disclosure.", {})]], 26, color=DIM, anchor="middle")
dh = 16 * 14.0 / 83.6
pic("p_dots.png", x, y + 2.05, 14.0, dh, alt="1,325 dots: 760 dim, 522 light, 30 yellow; in the last column 11 red rings and 2 red dots.")
lx_ = x + 83.1 * 14.0 / 83.6
rule(lx_, y + 2.05 + dh + 0.12, lx_, y + 6.55, RED, 2.5)
ly = y + 5.0
for (off, col, n, t) in [(0, "2C3E70", "760", "stopped at the pre-filter"), (4.6, PAPER, "533", "“no trade”"), (7.4, BRASS, "30", "on hold"), (9.9, RED, "2", "live proposals")]:
    oval(x + off, ly + 0.08, 0.3, col, DIM if off == 0 else None, 1.5)
    text(x + off + 0.42, ly, 3.9, 0.46, [[(n + " ", {"bold": True, "color": WHITE}), (t, {})]], 23, color=DIM, anchor="middle")
text(x, y + 5.5, w - 0.6, 0.45, "Agents read 565 disclosures. The 13 in the last column met every rule; the 11 rings are counted in “no trade”.", 21, color=DIM, leading=1.0)
text(x + w - 3.2, y + 6.25, 3.25, 2.3, "13", 180, font=NUM, color=RED, anchor="middle", align="right", space=-6)
text(x, y + 6.45, w - 3.5, 0.85, "disclosures met every rule", 44, font=HEAD, color=WHITE, anchor="middle", align="right")
text(x, y + 7.35, w - 3.5, 1.0, [[("2 became live proposals", {"bold": True, "color": WHITE}), (" (14 and 16 December 2026); 11 did not, 10 of them stopped by the risk gate.", {})], [("The gain of the proposals has not been measured yet.", {})]], 24, align="right", color=DIM, leading=1.02)
for j, (num, lbl) in enumerate([("4,819", "automated tests"), ("94%", "test coverage; 98% in the risk module"), ("5 / 5", "CI (automated check) jobs passed"), ("280", "end-to-end tests, within the total")]):
    tw = (w - 0.6) / 4
    cx = x + j * (tw + 0.2)
    rect(cx, y + 9.0, tw, 1.75, NAVY2, None, radius=0.14)
    text(cx + 0.22, y + 9.02, tw - 0.3, 0.9, num, 50, font=NUM, color=PAPER, anchor="middle")
    text(cx + 0.22, y + 9.92, tw - 0.35, 0.75, lbl, 21, color=DIM, leading=0.95)
rect(bx, by + bh_ - 1.42, bw, 1.42, RED, None)
text(bx + 0.6, by + bh_ - 1.42, bw - 1.2, 1.42, ["KAPtan can show why it proposes something;", "it cannot yet show that the proposal pays off."], 34, font=HEAD, italic=True, color=WHITE, anchor="middle", leading=0.98)

# =============================================================================
# Team
# =============================================================================
tx, ty = 17.71, 39.62
label(tx, ty + 0.35, 7, "PROJECT TEAM")
for i, (first, last, photo) in enumerate([("Cem", "Özal", "ph_cem.png"), ("Gizem Fatma", "Kılıç", None), ("Ecem", "Tüysüz", "ph_ecem.png"), ("Emre", "Kurubaş", "ph_emre.png")]):
    cx, d = tx + i * 3.5 + 0.5, 2.5
    oval(cx - 0.1, ty + 1.0, d + 0.2, None, BRASS, 1.5)
    ph_ = oval(cx, ty + 1.1, d, TINT, BRASSD, 2.5)
    ph_.name = f"Photo {i + 1}: {first} {last}"
    if photo:
        pic(photo, cx, ty + 1.1, d, d, alt=f"{first} {last}")
        oval(cx, ty + 1.1, d, None, BRASSD, 2.5)
    else:
        write(ph_.text_frame, first[0] + last[0], 60, color=BRASSD, font=NUM, align="center", anchor="middle")
    text(cx - 0.5, ty + 3.88, d + 1.0, 0.5, f"{first} {last}", 26, bold=True, align="center")
rect(17.11, 39.62, 15.21, 0.07, RED, None)
text(tx, ty + 4.75, 14.0, 1.2, "* All KAP disclosures, funds included (MKK, 2025). Screenshots are from test mode, with the interface in Turkish; company and amounts are fictional. "
     "Sources: project database (16 December 2026), CI run #66 (15 December 2026). This poster is not investment advice.", 20, color=MUTED, leading=1.0)

prs.core_properties.title = "KAPtan: project poster"
prs.core_properties.author = "Cem Özal, Gizem Fatma Kılıç, Ecem Tüysüz, Emre Kurubaş"
prs.save(OUT)
print("wrote", OUT)
