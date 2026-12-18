/**
 * What a draft's pixels and samples depend on beyond the plan and the clip: the engine's own
 * code, the style's template files and the analysis's shot list. Each is an opaque stamp that
 * changes whenever its input changes, so a changed input never serves an old draft.
 */
export interface DraftInputs {
  /** DRAFT_FORMAT, and the render, encode and viz package versions and build times. */
  readonly engine: string;
  /** The style folder's template files (paths, sizes, times); 'none' for an unknown style. */
  styleStamp(styleId: string): Promise<string>;
  /** The analysis's shots.json (caption page breaks); 'none' when there is none. */
  shotsStamp(analysisId: string): Promise<string>;
  /**
   * The files the audio master mixes besides the clip: the music track and the bundled sound
   * effects. The style folder comes from styleStamp (walked once per draft); a story's
   * voiceover is muxed into its backdrop clip, so the clip's sha already covers it.
   */
  soundsStamp(req: { readonly musicTrackId?: string }): Promise<string>;
  /**
   * The music track's beat facts in the catalogue (bpm, first beat, length, beat strength):
   * render lands visuals on its beats, so a catalogue edit is a new draft even when the music
   * file stays the same. 'none' for a track the catalogue does not have.
   */
  beatsStamp(musicTrackId: string): Promise<string>;
}
