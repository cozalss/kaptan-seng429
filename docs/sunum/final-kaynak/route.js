// The cover's course from the first commit to the final, in slide inches. art.js draws the
// dashed line through these points; build.js puts the dated labels beside them.
module.exports = {
  points: [[7.6, 6.5], [8.6, 5.45], [9.75, 4.6], [10.9, 3.4], [12.0, 2.1]],
  stops: [
    ["1 OCT", "first commit"],
    ["30 OCT", "first live run"],
    ["7 DEC", "progress report"],
    ["14 DEC", "first live proposal"],
    ["21 DEC", "final"],
  ],
};
