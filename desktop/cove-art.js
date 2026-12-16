// The CRM and the desktop tab share these strokes. Matching Bézier segments
// let the crest round into cheeks and the inside of the wave become a smile.
export const wave = {
  crest: "M4 28 C12 27 11 8 26 8 C32 8 36.5 11 37.5 15.5 C30 12.5 24.5 16.5 25.5 22 C26.5 28 36 31 44 25 C42 38 21 46 4 35",
  ripple: "M12 30 C15.5 28.75 18 25 19 21",
};
export const face = {
  crest: "M4 27 C4 17 15 6 27 6 C33 6 38 9 39 13 C34 12 31 15 35 17 C41 20 44 24 44 29 C44 44 4 46 4 27",
  ripple: "M20.5 29 C22 32.5 26 32.5 27.5 29",
};
export const eyes = "M16.5 22.5v2.5 M31.5 22.5v2.5";

export function coveDrawing(open = false, activity = "idle") {
  return open || ["listening", "speaking", "working", "sending"].includes(activity) ? face : wave;
}
