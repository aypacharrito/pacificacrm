/** Whether `next` (what the site runs now) is newer code than the page's own release. Both come from the running
 * deploy (deployInfo), never from the build, which isn't told its commit. A page that doesn't know its release never
 * reports an update, so it can't reload in a loop. */
export function isNewRelease(current: string, next: unknown): next is string {
  return Boolean(current) && typeof next === "string" && /^[a-zA-Z0-9._-]{1,100}$/.test(next) && next !== "local" && next !== current;
}
