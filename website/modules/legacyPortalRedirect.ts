import ExecutionEnvironment from '@docusaurus/ExecutionEnvironment';

// The TRUSCA documentation lived at /trusca/ on this host until the project
// moved to bomlens/bomlens-portal. GitHub Pages does not redirect a moved
// project site, so a request for an old page now reaches this site's 404 page;
// send it on to the same path under the new site, keeping query and fragment.
const OLD_PREFIX = '/trusca';
const NEW_BASE = 'https://bomlens.github.io/bomlens-portal';

export function legacyTarget(
  pathname: string,
  search: string,
  hash: string
): string | null {
  if (pathname !== OLD_PREFIX && !pathname.startsWith(`${OLD_PREFIX}/`)) {
    return null;
  }
  const rest = pathname.slice(OLD_PREFIX.length) || '/';
  return `${NEW_BASE}${rest}${search}${hash}`;
}

export default (() => {
  if (!ExecutionEnvironment.canUseDOM) {
    return;
  }
  const {pathname, search, hash} = window.location;
  const target = legacyTarget(pathname, search, hash);
  if (target) {
    window.location.replace(target);
  }
})();
