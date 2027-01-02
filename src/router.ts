import { useEffect, useLayoutEffect, useState } from 'preact/hooks';

function currentRoute(): string {
  return location.hash.replace(/^#/, '') || '/';
}

/**
 * What each browser history entry remembers about itself: its place in the
 * list, the route it was opened from, and anything a page wants back when
 * it's returned to (see keepInEntry).
 */
interface Entry {
  at: number;
  from: string | null;
  kept?: Record<string, string>;
}

const entry = (): Entry | null => (history.state as { entry?: Entry } | null)?.entry ?? null;
const tag = (e: Entry) => history.replaceState({ ...(history.state as object | null), entry: e }, '');

/** How far down each entry was scrolled when it was left. */
const scrolls = new Map<number, number>();

/**
 * The current route. A page opened from another starts at its top; going back
 * to one returns to where it was scrolled. The browser can't be left to do
 * either: to it these are all one document, and on the way back it scrolls
 * before the (often longer) page is there.
 */
export function useRoute(): string {
  const [view, setView] = useState(() => {
    if (!entry()) tag({ at: 0, from: null });
    return { route: currentRoute(), at: entry()!.at, scroll: null as number | null };
  });
  useEffect(() => {
    // Listening for scrolls, rather than reading the position on the way out:
    // by then the browser may already have moved it for the next page.
    let at = view.at;
    let route = view.route;
    let settled = true;
    let mine = entry()!;
    // Tapping the tab you're already on makes the browser forget the entry's
    // state without changing the route, so put it back.
    const remember = () => {
      const e = entry();
      if (e) mine = e;
      else tag(mine);
    };
    const onScroll = () => {
      if (!settled || currentRoute() !== route) return;
      remember();
      scrolls.set(at, window.scrollY);
    };
    const onPop = () => {
      if (currentRoute() === route) remember();
      else settled = false;
    };
    const onChange = () => {
      let scroll = 0;
      const here = entry();
      if (here) scroll = scrolls.get(here.at) ?? 0;
      else tag({ at: at + 1, from: route });
      mine = entry()!;
      at = mine.at;
      route = currentRoute();
      if (!here) scrolls.delete(at);
      settled = true;
      setView({ route, at, scroll });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('popstate', onPop);
    window.addEventListener('hashchange', onChange);
    history.scrollRestoration = 'manual';
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('popstate', onPop);
      window.removeEventListener('hashchange', onChange);
    };
  }, []);
  // Once the new page is in place, and before its own effects, so one that
  // opens at a particular field still can.
  useLayoutEffect(() => {
    if (view.scroll !== null) window.scrollTo(0, view.scroll);
  }, [view]);
  return view.route;
}

export function navigate(route: string): void {
  location.hash = route;
}

const path = (route: string) => route.split('?')[0];

/**
 * An on-page Back, Cancel or Save: the same as the phone's own back gesture
 * when that leads to `route`, so it keeps your place there; otherwise opens it.
 */
export function goBack(route: string): void {
  const from = entry()?.from;
  if (from && path(from) === path(route)) history.back();
  else navigate(route);
}

/** Something this page should still show when it's come back to, or null. */
export function keptInEntry(key: string): string | null {
  return entry()?.kept?.[key] ?? null;
}

export function keepInEntry(key: string, value: string): void {
  const e = entry();
  if (e) tag({ ...e, kept: { ...e.kept, [key]: value } });
}
