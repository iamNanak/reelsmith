const SAFE = /^[\w@%+=:,./-]+$/;

function quote(arg: string): string {
  if (SAFE.test(arg)) return arg;
  return `'${arg.replaceAll("'", `'\\''`)}'`;
}

/**
 * A readable command line for error messages and logs. Display only: commands are always run
 * from the argument array, never from this string.
 */
export function formatCommand(file: string, args: readonly string[]): string {
  return [file, ...args].map(quote).join(' ');
}
