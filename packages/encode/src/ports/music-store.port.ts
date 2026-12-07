/** The file operations around a processed music track. */
export interface MusicFiles {
  makeDir(dir: string): Promise<void>;
  rename(from: string, to: string): Promise<void>;
  remove(path: string): Promise<void>;
  writeText(path: string, text: string): Promise<void>;
}
