"""Adds Morph transitions and animation timelines to the deck that build.js wrote.

Usage: animate.py in.pptx out.pptx          the slide show: transitions and animations
       animate.py in.pptx out.pptx --plain  the reading edition: only stores each image once

Every shape is found by the name build.js gave it. Names that start with "!!" are Morph
pairs and are left to the transition; everything else gets an entrance here. All effects
start by themselves after the transition, so one click still means one slide.
"""
import hashlib
import html
import os
import posixpath
import re
import sys
import zipfile

W, H = 13.333, 7.5
MORPH = 1200
ID = "@@ID@@"
CHECK = os.environ.get("CHECK") == "1"   # short ambient loops, so a test video stays short


class Timeline:
    def __init__(self, xml):
        self.shapes = {}
        self.order = []
        for m in re.finditer(r"<p:(sp|pic|cxnSp)>.*?</p:\1>", xml, re.S):
            blk = m.group(0)
            mm = re.search(r'<p:cNvPr id="(\d+)" name="([^"]*)"', blk)
            name = html.unescape(mm.group(2))
            self.shapes[name] = (mm.group(1), m.group(1) == "sp" and "<a:t>" in blk)
            self.order.append(name)
        self.fx = []
        self.touched = set()
        self.groups = {}

    # ---- plumbing -----------------------------------------------------------
    def has(self, name):
        return name in self.shapes

    def names(self, pattern):
        rx = re.compile(pattern)
        return [n for n in self.order if rx.fullmatch(n)]

    def _add(self, name, at, cls, pid, sub, body):
        if name not in self.shapes:
            raise KeyError(f"no shape named {name!r}")
        spid, text = self.shapes[name]
        self.touched.add(name)
        # PowerPoint keeps one effect per (shape, grpId) on a text shape: give each its own group
        grp = ""
        if text:
            self.groups[name] = self.groups.get(name, -1) + 1
            grp = f' grpId="{self.groups[name]}"'
        self.fx.append((int(at), len(self.fx),
                        f'<p:par><p:cTn id="{ID}" presetID="{pid}" presetClass="{cls}" presetSubtype="{sub}" fill="hold"{grp} '
                        f'nodeType="@@NODE@@"><p:stCondLst><p:cond delay="{int(at)}"/></p:stCondLst>'
                        f"<p:childTnLst>{body(spid)}</p:childTnLst></p:cTn></p:par>"))

    @staticmethod
    def _tgt(spid):
        return f'<p:tgtEl><p:spTgt spid="{spid}"/></p:tgtEl>'

    def _vis(self, spid, value="visible", delay=0):
        return (f'<p:set><p:cBhvr><p:cTn id="{ID}" dur="1" fill="hold"><p:stCondLst><p:cond delay="{int(delay)}"/></p:stCondLst></p:cTn>'
                f"{self._tgt(spid)}<p:attrNameLst><p:attrName>style.visibility</p:attrName></p:attrNameLst></p:cBhvr>"
                f'<p:to><p:strVal val="{value}"/></p:to></p:set>')

    def _filter(self, spid, flt, dur, way="in"):
        return (f'<p:animEffect transition="{way}" filter="{flt}"><p:cBhvr><p:cTn id="{ID}" dur="{int(dur)}"/>'
                f"{self._tgt(spid)}</p:cBhvr></p:animEffect>")

    def _prop(self, spid, attr, points, dur):
        tav = "".join(f'<p:tav tm="{tm}"><p:val><p:strVal val="{v}"/></p:val></p:tav>' for tm, v in points)
        return (f'<p:anim calcmode="lin" valueType="num"><p:cBhvr additive="base"><p:cTn id="{ID}" dur="{int(dur)}" decel="100000" fill="hold"/>'
                f"{self._tgt(spid)}<p:attrNameLst><p:attrName>{attr}</p:attrName></p:attrNameLst></p:cBhvr><p:tavLst>{tav}</p:tavLst></p:anim>")

    def _motion(self, spid, path, dur, ease=0):
        return (f'<p:animMotion origin="layout" path="{path}" pathEditMode="relative" rAng="0" ptsTypes="AA"><p:cBhvr>'
                f'<p:cTn id="{ID}" dur="{int(dur)}" accel="{ease}" decel="{ease}" fill="hold"/>{self._tgt(spid)}'
                f"<p:attrNameLst><p:attrName>ppt_x</p:attrName><p:attrName>ppt_y</p:attrName></p:attrNameLst></p:cBhvr></p:animMotion>")

    def _scale(self, spid, pct, dur, rev=False):
        r = ' autoRev="1"' if rev else ""
        return (f'<p:animScale><p:cBhvr><p:cTn id="{ID}" dur="{int(dur)}"{r} fill="hold"/>{self._tgt(spid)}</p:cBhvr>'
                f'<p:by x="{pct * 1000}" y="{pct * 1000}"/></p:animScale>')

    # ---- entrances ------------------------------------------------------------
    def appear(self, name, at):
        self._add(name, at, "entr", 1, 0, lambda s: self._vis(s))

    def fade(self, name, at, dur=500):
        self._add(name, at, "entr", 10, 0, lambda s: self._vis(s) + self._filter(s, "fade", dur))

    def rise(self, name, at, dur=600, by=0.045):
        self._add(name, at, "entr", 47, 0, lambda s: self._vis(s) + self._filter(s, "fade", dur * 0.8)
                  + self._prop(s, "ppt_y", [(0, f"#ppt_y+{by}"), (100000, "#ppt_y")], dur))

    def slide_in(self, name, at, dur=500, by=-0.03):
        self._add(name, at, "entr", 47, 0, lambda s: self._vis(s) + self._filter(s, "fade", dur * 0.8)
                  + self._prop(s, "ppt_x", [(0, f"#ppt_x+{by}"), (100000, "#ppt_x")], dur))

    def pop(self, name, at, dur=420, start=0.55):
        pts = lambda a: [(0, f"#ppt_{a}*{start}"), (70000, f"#ppt_{a}*1.07"), (100000, f"#ppt_{a}")]
        self._add(name, at, "entr", 53, 0, lambda s: self._vis(s) + self._filter(s, "fade", dur * 0.6)
                  + self._prop(s, "ppt_w", pts("w"), dur) + self._prop(s, "ppt_h", pts("h"), dur))

    def stamp(self, name, at, dur=480):
        pts = lambda a: [(0, f"#ppt_{a}*1.7"), (80000, f"#ppt_{a}*0.96"), (100000, f"#ppt_{a}")]
        self._add(name, at, "entr", 53, 0, lambda s: self._vis(s) + self._filter(s, "fade", dur * 0.5)
                  + self._prop(s, "ppt_w", pts("w"), dur) + self._prop(s, "ppt_h", pts("h"), dur))

    def wipe(self, name, at, dur=500, side="left"):
        sub = {"left": 8, "up": 1, "right": 2, "down": 4}[side]
        self._add(name, at, "entr", 22, sub, lambda s: self._vis(s) + self._filter(s, f"wipe({side})", dur))

    # ---- exits, emphasis, motion ------------------------------------------------
    def vanish(self, name, at):
        self._add(name, at, "exit", 1, 0, lambda s: self._vis(s, "hidden"))

    def fade_out(self, name, at, dur=400):
        self._add(name, at, "exit", 10, 0, lambda s: self._filter(s, "fade", dur, "out") + self._vis(s, "hidden", dur - 1))

    def pulse(self, name, at, pct=114, dur=240):
        self._add(name, at, "emph", 6, 0, lambda s: self._scale(s, pct, dur, rev=True))

    def drift(self, name, pct=104, dur=20000):
        """A very slow zoom, so a still slide is never quite still."""
        self._add(name, 0, "emph", 6, 0, lambda s: self._scale(s, pct, 5000 if CHECK else dur))

    def move(self, name, at, pts, dur, ease=0):
        """pts: offsets from the shape's place on the slide, in inches."""
        path = "M " + " L ".join(f"{x / W:.5f} {y / H:.5f}" for x, y in pts) + " E"
        self._add(name, at, "path", 0, 0, lambda s: self._motion(s, path, dur, ease))

    # ---- composites -------------------------------------------------------------
    def counter(self, prefix, at, dur=900):
        """Frames wait one slide-height above; each drops in for its turn, the last one stays."""
        frames = self.names(re.escape(prefix) + r"\d+")
        frames.sort(key=lambda n: int(n[len(prefix):]))
        if len(frames) == 1:
            self.fade(frames[0], at, 400)
            return at + 400
        step = dur / (len(frames) - 1)
        for i, n in enumerate(frames):
            t = at + i * step
            if i == len(frames) - 1:
                self.appear(n, t)
            else:
                self.move(n, t, [(0, 0), (0, H)], 1)
                self.vanish(n, t + step)
        return at + dur

    def spot(self, name, at, hold=1100):
        """A dimming veil parked above the slide: drop it in, hold, fade it away."""
        self.move(name, at, [(0, 0), (0, H)], 1)
        self.fade(name, at, 350)
        self.fade_out(name, at + hold, 450)

    # ---- output -----------------------------------------------------------------
    def render(self):
        if not self.fx:
            return ""
        counter = iter(range(5, 100000))
        out = []
        for i, (_, _, x) in enumerate(sorted(self.fx, key=lambda f: (f[0], f[1]))):
            x = x.replace("@@NODE@@", "afterEffect" if i == 0 else "withEffect")
            out.append(re.sub(ID, lambda _m: str(next(counter)), x))
        bld = "".join(f'<p:bldP spid="{self.shapes[n][0]}" grpId="{g}"/>' for n, last in self.groups.items() for g in range(last + 1))
        return ('<p:timing><p:tnLst><p:par><p:cTn id="1" dur="indefinite" restart="never" nodeType="tmRoot"><p:childTnLst>'
                '<p:seq concurrent="1" nextAc="seek"><p:cTn id="2" dur="indefinite" nodeType="mainSeq"><p:childTnLst>'
                '<p:par><p:cTn id="3" fill="hold"><p:stCondLst><p:cond delay="indefinite"/>'
                '<p:cond evt="onBegin" delay="0"><p:tn val="2"/></p:cond></p:stCondLst><p:childTnLst>'
                '<p:par><p:cTn id="4" fill="hold"><p:stCondLst><p:cond delay="0"/></p:stCondLst><p:childTnLst>'
                + "".join(out) +
                "</p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn></p:par></p:childTnLst></p:cTn>"
                '<p:prevCondLst><p:cond evt="onPrev" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:prevCondLst>'
                '<p:nextCondLst><p:cond evt="onNext" delay="0"><p:tgtEl><p:sldTgt/></p:tgtEl></p:cond></p:nextCondLst></p:seq>'
                "</p:childTnLst></p:cTn></p:par></p:tnLst>"
                + (f"<p:bldLst>{bld}</p:bldLst>" if bld else "") + "</p:timing>")


def morph(dur):
    return ('<mc:AlternateContent xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006">'
            '<mc:Choice xmlns:p159="http://schemas.microsoft.com/office/powerpoint/2015/09/main" Requires="p159">'
            f'<p:transition xmlns:p14="http://schemas.microsoft.com/office/powerpoint/2010/main" spd="slow" p14:dur="{dur}">'
            '<p159:morph option="byObject"/></p:transition></mc:Choice>'
            '<mc:Fallback><p:transition spd="slow"><p:fade/></p:transition></mc:Fallback></mc:AlternateContent>')


FADE_IN = '<p:transition spd="slow"><p:fade/></p:transition>'

# ---- choreography, one function per slide -------------------------------------------


def s1(t):
    """Cover: the wordmark, then the course is drawn stop by stop and the boat arrives."""
    t.drift("!!chart")
    t.fade("compass", 700, 1400)
    t.fade("!!kickCover", 300, 700)
    t.rise("!!brand", 500, 1000, 0.05)
    t.pop("!!dot", 1400, 450, 0.2)
    t.pulse("!!dot", 2300, 130, 300)
    t.rise("subtitle", 1500, 700)
    t.fade("tagline", 1900, 700)
    t.wipe("agLine", 2300, 700)
    for i in range(4):
        t.rise(f"ag{i}", 2500 + i * 170, 500)
        t.fade(f"name{i}", 2650 + i * 170, 500)
    t.fade("date", 3400, 600)
    go, dur = 1700, 2600                        # the wipe crosses the whole slide; stops light up as it passes
    t.wipe("routeArt", go, dur)
    for i, x in enumerate([7.6, 8.6, 9.75, 10.9, 12.0]):
        t.fade(f"wp{i}", go + x / W * dur + 60, 450)
    t.pop("!!boat", go + 12.0 / W * dur + 150, 500, 0.3)
    t.pulse("!!boat", go + dur + 500, 118, 300)


def s2(t):
    t.fade("lbP", 300)
    end = t.counter("cnt", 450, 1100)
    t.fade("pTx", end - 150, 600)
    t.fade("lbA", 1500)
    for j in range(3):
        a = 1650 + j * 380
        t.rise(f"card{j}", a)
        t.pop(f"cardI{j}", a + 200)
        t.fade(f"cardN{j}", a + 250)
        t.fade(f"cardH{j}", a + 250)
        t.fade(f"cardB{j}", a + 380)
        t.fade(f"cardF{j}", a + 560)
        if j < 2:
            t.wipe(f"arr{j}", a + 300, 250)
    t.wipe("rule", 3100, 700)
    t.fade("lbK", 3250)
    for j in range(3):
        t.pop(f"kbI{j}", 3400 + j * 140)
        t.slide_in(f"kb{j}", 3450 + j * 140)
    t.fade("kbN", 3950)
    t.fade("lbS", 3700)
    for j in range(3):
        t.slide_in(f"leg{j}", 3850 + j * 120)
        t.wipe(f"legL{j}", 4250 + j * 70, 300)
    t.pop("fuse", 4500)
    t.pulse("fuse", 4950)
    t.fade("recT", 4800)
    t.fade("lbT", 4400)
    t.wipe("tl", 4600, 700)
    for j in range(6):
        t.pop(f"doc{j}", 4750 + j * 70, 300)
    t.pulse("!!dot", 5250, 140, 280)
    t.fade("tlNow", 5250)
    t.fade("tlPast", 5400)
    for j in range(3):
        t.fade(f"late{j}", 5500 + j * 90, 400)
    t.fade("tlLate", 5700)
    t.fade("tlN", 5900)


def s3(t):
    cols, w, y_a, y_b, elbow, kx = [0.6, 2.7, 4.8, 6.9, 9.0, 11.1], 1.6, 2.8, 4.6, 3.72, 0.35
    t.fade("rowA", 300)
    for i in range(3):
        t.pop(f"legSw{i}", 350 + i * 90, 300)
        t.fade(f"legTx{i}", 400 + i * 90)
    row_a = [["nKAP"], ["nPre"], ["nCls"], ["nTrio0", "nTrio1", "nTrio2"], ["nMerge"], ["nSkep"]]
    for i, group in enumerate(row_a):
        for n in group:
            t.pop(n, 450 + i * 120, 380, 0.7)
            t.pop("ic_" + n, 560 + i * 120, 300)
    for n in ["cA0", "cA1", "fanOut0", "fanOut1", "fanOut2", "fanIn0", "fanIn1", "fanIn2", "cA4"]:
        t.wipe(n, 1150, 350)
    t.wipe("e0", 1400, 180, "up")
    t.wipe("e1", 1550, 380, "right")
    t.wipe("e2", 1900, 180, "up")
    t.wipe("e3", 2050, 120)
    t.fade("rowB", 1500)
    row_b = ["nRule", "nComp", "nRisk", "nHuman", "nSlip", "nLog"]
    for i, n in enumerate(row_b):
        t.pop(n, 1700 + i * 110, 380, 0.7)
        t.pop("ic_" + n, 1800 + i * 110, 300)
    for i in range(5):
        t.wipe(f"cB{i}", 2300, 350)
    # the red dot is one disclosure: it runs the whole path and stops at the user
    x0, go = 0.45, 2800
    xa, xh = cols[5] + w / 2, cols[3] + w / 2
    d_a, d_b, d_c, d_d, d_e = 2300, 260, 1500, 240, 1600
    t.move("!!dot", go, [(0, 0), (xa - x0, 0)], d_a)
    for i, group in enumerate(row_a):
        arrive = go + (cols[i] + w / 2 - x0) / (xa - x0) * d_a
        for n in group:
            t.pulse(n, arrive - 120, 108, 200)
    t1 = go + d_a
    t.move("!!dot", t1, [(xa - x0, 0), (xa - x0, elbow - y_a)], d_b)
    t.move("!!dot", t1 + d_b, [(xa - x0, elbow - y_a), (kx - x0, elbow - y_a)], d_c, 30000)
    t.move("!!dot", t1 + d_b + d_c, [(kx - x0, elbow - y_a), (kx - x0, y_b - y_a)], d_d)
    t2 = t1 + d_b + d_c + d_d
    t.move("!!dot", t2, [(kx - x0, y_b - y_a), (xh - x0, y_b - y_a)], d_e)
    for i, n in enumerate(row_b[:3]):
        t.pulse(n, t2 + (cols[i] + w / 2 - kx) / (xh - kx) * d_e - 120, 108, 200)
    t.pulse("nHuman", t2 + d_e - 60, 116, 320)
    # the rules build while the dot is on its way
    t.wipe("rule", 3000, 700)
    t.fade("lbR", 3150)
    for j in range(4):
        a = 3300 + j * 220
        t.rise(f"ev{j}", a, 500)
        t.pop(f"evC{j}", a + 150)
        t.fade(f"evN{j}", a + 200)
    t.counter("chk", 4200, 600)
    t.fade("chkL", 4350)
    t.fade("then", 4900, 700)


def s4(t):
    step, cw = 1.52, 1.24
    t.wipe("div", 400, 700, "up")
    t.fade("lbC", 300)
    for j in range(4):
        a = 450 + j * 260
        t.rise(f"mc{j}", a)
        t.fade(f"mcT{j}", a + 220)
        if j < 3:
            t.wipe(f"mcA{j}", a + 380, 250)
    # the request tries each provider in turn and comes to rest on HOLD
    go, x0, prev = 1700, 0.43, 0.0
    for j in range(4):
        x = 0.6 + j * step + cw / 2 - x0
        t.move("!!dot", go + j * 560, [(prev, 0), (x, 0)], 440, 30000)
        t.pulse(f"mc{j}", go + j * 560 + 380, 105, 180)
        prev = x
    t.fade("mcNote", 2500, 600)
    t.fade("lbL", 2900)
    for j in range(4):
        t.counter(f"lv{j}_", 3050 + j * 200, 600)
        t.fade(f"lvL{j}", 3200 + j * 200)
    # the hidden instruction leaves the quote and knocks on each layer in turn
    t.fade("lbH", 3900)
    t.rise("quote", 4050)
    t.fade("quoteK", 4250)
    t.fade("quoteT", 4350, 700)
    t.pop("atkDot", 4800, 400, 0.3)
    y0, prev = 2.69, 0.0
    for j, y in enumerate([3.7, 4.32, 4.94, 5.63]):
        a = 5200 + j * 600
        if j < 3:
            t.slide_in(f"ly{j}", a, 500, 0.04)
            t.pop(f"lyB{j}", a + 150)
            t.fade(f"lyT{j}", a + 200)
            t.pop(f"lyI{j}", a + 300)
        else:
            t.rise("ly3", a)
            t.fade("lyT3", a + 200)
        t.move("atkDot", a + 100, [(0, prev), (0, y - y0)], 380, 30000)
        t.pulse("atkDot", a + 500, 140, 200)
        prev = y - y0
    end = t.counter("atk", 7700, 600)
    t.fade("atkL", 7800)
    t.fade("fa", end)
    t.fade("faL", end + 100)


def s5(t):
    sx, sy, sh = 4.05, 2.2, 0.6
    t.fade("shot", 350, 700)
    t.fade("lbS", 500)
    for j in range(7):
        a = 750 + j * 200
        t.pop(f"stB{j}", a)
        t.slide_in(f"stT{j}", a + 80, 450, -0.02)
        t.fade(f"stD{j}", a + 200)
        if j < 6:
            t.wipe(f"stL{j}", a + 200, 250, "up")
    t.rise("back", 2300)
    t.fade("backK", 2500)
    for j in range(4):
        t.pop(f"backD{j}", 2650 + j * 160, 300)
        t.slide_in(f"backT{j}", 2700 + j * 160)
    t.rise("ro", 3400)
    t.fade("roK", 3600)
    t.fade("roT", 3700, 700)
    # the dot runs the seven stages; each one is ticked as it passes
    go, per = 4300, 420
    t.fade("runDot", go - 250, 250)
    y0, prev = sy - 0.21, 0.0
    for j in range(7):
        y = sy + j * sh + 0.19
        t.move("runDot", go + j * per, [(0, prev), (0, y - y0)], per - 80)
        t.pop(f"stK{j}", go + j * per + per - 120, 300)
        prev = y - y0
    t.fade_out("runDot", go + 7 * per + 100, 300)


def s6(t):
    t.fade("shot", 350, 700)
    for j in range(3):
        a = 1000 + j * 1200
        t.spot(f"spot{j}", a, 950)
        t.wipe(f"ann{j}", a, 450)
        t.pop(f"annB{j}", a + 250)
        t.pop(f"bd{j}", a + 150)
        t.slide_in(f"it{j}", a + 250)
    for j in range(4):
        a = 4700 + j * 230
        t.rise(f"thF{j}", a, 500)
        t.rise(f"th{j}", a, 500)
        t.fade(f"thL{j}", a + 350)


def s7(t):
    t.wipe("div", 400, 700, "up")
    t.fade("lbF", 300)
    t.wipe("fb0", 450, 800)
    t.counter("f0_", 550, 800)
    t.fade("fl0", 800)
    t.wipe("fb1", 1500, 600)
    t.counter("f1_", 1550, 600)
    t.fade("fl1", 1750)
    t.fade("fr1", 2100)
    t.wipe("fb2", 2500, 600)
    t.counter("f2_", 2550, 600)
    t.fade("fl2", 2750)
    t.pop("fb3", 3150)
    t.fade("fr2", 3250)
    t.stamp("!!dot", 3800)
    t.pulse("!!dot", 4400, 135, 300)
    t.stamp("one", 3900)
    t.rise("oneL", 4100, 700)
    t.fade("lbM", 4700)
    for j in range(3):
        a = 4850 + j * 200
        t.fade(f"mL{j}", a)
        t.wipe(f"mB{j}", a, 600)
        t.fade(f"mV{j}", a + 450)
    t.fade("lbT", 5400)
    end = t.counter("tt", 5550, 1000)
    t.fade("ttL", end - 200)
    t.stamp("ciDisc", end, 520)
    t.fade("ciT", end + 250, 300)
    t.fade("ciL", end + 400)
    for j in range(4):
        a = end + 500 + j * 180
        t.rise(f"tc{j}", a, 500)
        t.fade(f"tn{j}", a + 200)
        t.fade(f"tl{j}", a + 300)
    t.fade("tx", end + 1500)


def s8(t):
    t.fade("compass", 4800, 1400)
    t.fade("lbL", 300)
    for j in range(3):
        a = 450 + j * 380
        t.pop(f"lsB{j}", a)
        t.slide_in(f"lsH{j}", a + 100)
        t.fade(f"lsT{j}", a + 260)
    t.wipe("div", 1500, 600, "up")
    t.fade("mK", 1700)
    for j in range(5):
        t.pop(f"mI{j}", 1850 + j * 160)
        t.slide_in(f"m{j}", 1900 + j * 160, 450, -0.02)
    t.fade("oK", 2800)
    for j in range(4):
        t.pop(f"oI{j}", 2950 + j * 200)
        t.slide_in(f"o{j}", 3000 + j * 200, 450, -0.02)
    t.wipe("rule", 4000, 800)
    t.rise("end", 4300, 800)
    t.pulse("!!dot", 4900, 150, 280)
    t.rise("q", 5200, 800)
    t.fade("links", 5700, 700)
    t.fade("team", 5950, 700)


SLIDES = [s1, s2, s3, s4, s5, s6, s7, s8]
CHROME = re.compile(r"!!(kick\w*|ttl\d+|frame|win\d|url)")   # fade in when the previous slide has no partner
LEFT_ALONE = re.compile(r"!!.*|band.*")


def dedupe_media(names, read):
    """pptxgenjs stores an image once per slide. Keep one copy and point every slide at it."""
    first, alias = {}, {}
    for n in names:
        if n.startswith("ppt/media/"):
            digest = hashlib.sha1(read(n)).hexdigest()
            if digest in first:
                alias[n] = first[digest]
            else:
                first[digest] = n
    return alias


def main(src, dst, plain=False):
    zin = zipfile.ZipFile(src)
    names = [n for n in zin.namelist() if not n.endswith("/")]
    alias = dedupe_media(names, zin.read)
    slide_no = lambda n: int(re.fullmatch(r"ppt/slides/slide(\d+)\.xml", n).group(1))
    slides = sorted((n for n in names if re.fullmatch(r"ppt/slides/slide\d+\.xml", n)), key=slide_no)
    out = {}
    prev_names = set()
    for n in ([] if plain else slides):
        no, xml = slide_no(n), zin.read(n).decode("utf8")
        t = Timeline(xml)
        SLIDES[no - 1](t)
        for name in t.order:
            if CHROME.fullmatch(name) and name not in prev_names and name not in t.touched:
                (t.rise if name.startswith("!!ttl") else t.fade)(name, 200 if name.startswith("!!ttl") else 100, 600)
        if t.has("caption") and "caption" not in t.touched:
            t.fade("caption", 700, 600)
        idle = [x for x in t.order if x not in t.touched and not LEFT_ALONE.fullmatch(x)]
        print(f"slide {no}: {len(t.fx):3d} effects" + (f"   no effect: {idle}" if idle else ""))
        marker = "</p:clrMapOvr>"
        assert marker in xml, n
        out[n] = xml.replace(marker, marker + (FADE_IN if no == 1 else morph(MORPH)) + t.render()).encode("utf8")
        prev_names = set(t.order)
    for n in names:                              # relationship files: send duplicates to the copy that is kept
        if n.endswith(".rels") and alias:
            base = posixpath.dirname(posixpath.dirname(n))
            rels = zin.read(n).decode("utf8")

            def fix(m):
                target = posixpath.normpath(posixpath.join(base, m.group(1)))
                return f'Target="{posixpath.relpath(alias[target], base)}"' if target in alias else m.group(0)
            out[n] = re.sub(r'Target="([^"]+)"', fix, rels).encode("utf8")
    with zipfile.ZipFile(dst, "w", zipfile.ZIP_DEFLATED) as zout:
        for n in names:
            if n not in alias:
                zout.writestr(n, out.get(n) or zin.read(n))
    print("wrote", dst, f"({len(alias)} duplicate images dropped)")


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2], plain="--plain" in sys.argv[3:])
