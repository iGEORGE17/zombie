/**
 * Run one piece of a frame without letting it take the whole game down. An exception thrown inside
 * requestAnimationFrame would otherwise stop the loop for good (a frozen screen to the player and a
 * "gameplay crash" to the platform). Each distinct error is logged once, so a fault that repeats every
 * frame doesn't flood the console.
 */
const seen = new Set<string>();

export function safely(label: string, fn: () => void): boolean {
  try {
    fn();
    return true;
  } catch (e) {
    const msg = `${label}: ${e instanceof Error ? e.message : String(e)}`;
    if (!seen.has(msg) && seen.size < 50) {
      seen.add(msg);
      console.error('[antidote-run]', msg, e);
    }
    return false;
  }
}
