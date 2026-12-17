// ExpoCut values, unsourced. On the Jupitrr clip (a medium-close talking head) the median face
// box is 6.2 % of the frame, so GRADE_STRONG_ON_SKIN stays quiet there: it is for close-up selfies.

/** A face taking more than this share of the frame (median box area) counts as big. */
export const SKIN_FACE_SHARE = 0.08;

/** A LUT blended above this strength is strong enough to push skin tones. */
export const STRONG_LUT = 0.6;
