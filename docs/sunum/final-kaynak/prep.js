// Prepares every image the deck uses: page captures (copied or cropped) and the round icon badges.
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const sharp = require("sharp");
const path = require("path");
const fa = require("react-icons/fa6");

const SRC = "c:/Users/cemmo/Desktop/SENG429-Proje-Arastirma/kaptan-panel/.playwright-mcp/deck/final/";
const OUT = path.join(__dirname, "media");
const S = 256;
const ICONS = [
  ["ic_agent", fa.FaRobot, "F0A35A", "070B18", null],
  ["ic_code", fa.FaCode, "2C3A63", "F2EBDD", null],
  ["ic_source", fa.FaFileLines, "2C3A63", "F2EBDD", null],
  ["ic_human", fa.FaUser, "F2EBDD", "E0472B", null],
  ["ic_tests", fa.FaFlask, "1B2647", "F0A35A", "F0A35A"],
  ["ic_cover", fa.FaShieldHalved, "1B2647", "F0A35A", "F0A35A"],
  ["ic_attack", fa.FaBug, "1B2647", "F0A35A", "F0A35A"],
  ["ic_read", fa.FaBookOpen, "1B2647", "F0A35A", "F0A35A"],
  ["ic_rules", fa.FaScaleBalanced, "1B2647", "F2EBDD", "A3ACC4"],
  ["ic_approve", fa.FaUserCheck, "E0472B", "F2EBDD", null],
  ["ic_archive", fa.FaBoxArchive, "1B2647", "F0A35A", "F0A35A"],
  ["ic_memory", fa.FaClockRotateLeft, "1B2647", "F0A35A", "F0A35A"],
  ["ic_law", fa.FaLandmark, "1B2647", "F0A35A", "F0A35A"],
  ["ic_pause", fa.FaPause, "E0472B", "F2EBDD", null],
];
const GLYPHS = [["ic_check", fa.FaCheck, "F2EBDD"], ["ic_tick", fa.FaCircleCheck, "F0A35A"], ["ic_open", fa.FaRegCircle, "A3ACC4"]];

(async () => {
  for (const [name, Icon, bg, fg, ring] of ICONS) {
    const stroke = ring ? ` stroke="#${ring}" stroke-width="8"` : "";
    const disc = Buffer.from(
      `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}"><circle cx="${S / 2}" cy="${S / 2}" r="${S / 2 - 6}" fill="#${bg}"${stroke}/></svg>`);
    const glyph = await sharp(Buffer.from(renderToStaticMarkup(React.createElement(Icon, { size: 132, color: "#" + fg })))).png().toBuffer();
    await sharp(disc).composite([{ input: glyph, gravity: "centre" }]).png().toFile(path.join(OUT, name + ".png"));
  }
  for (const [name, Icon, fg] of GLYPHS)
    await sharp(Buffer.from(renderToStaticMarkup(React.createElement(Icon, { size: 256, color: "#" + fg })))).png().toFile(path.join(OUT, name + ".png"));

  const png = { compressionLevel: 9 };
  for (const n of ["home", "param", "okunanlar", "gecmis", "piyasalar"])
    await sharp(SRC + n + ".png").png(png).toFile(path.join(OUT, `t_${n}.png`));
  // the reasons page: the story column with a little margin (css 1300 x 1375 at 2x)
  await sharp(SRC + "neden-full.png").extract({ left: 140, top: 220, width: 2600, height: 2750 }).png(png).toFile(path.join(OUT, "t_neden.png"));
  // the simulation form and its process panel (css 1200 x 815 at 2x)
  await sharp(SRC + "sim-form-koru.png").extract({ left: 240, top: 1370, width: 2400, height: 1630 }).png(png).toFile(path.join(OUT, "t_sim.png"));
  for (const n of ["t_home", "t_neden", "t_param", "t_piyasalar", "t_sim", "t_okunanlar", "t_gecmis"]) {
    const m = await sharp(path.join(OUT, n + ".png")).metadata();
    console.log(n, m.width, m.height);
  }
  console.log("media ok");
})();
