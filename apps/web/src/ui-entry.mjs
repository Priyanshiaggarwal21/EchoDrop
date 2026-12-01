/** Initial navigation only; intentionally has no responsibility for sign-in sessions. */
export function resolveInitialNavigation(route, welcomeSeen) {
  return route.screen === 'Welcome' && welcomeSeen
    ? { screen: 'Home', mode: 'files', depth: 1, previous: 'Welcome' }
    : route;
}
