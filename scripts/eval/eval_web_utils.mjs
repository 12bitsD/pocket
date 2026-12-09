export function countHero(html) {
  return (html.match(/class="hero(?:\s[^"]*)?"/g) || []).length;
}

export function waitForStore(store, predicate, label) {
  if (predicate(store.getState())) {
    return Promise.resolve(store.getState());
  }
  return new Promise((resolve, reject) => {
    let unsub = () => {};
    const timer = setTimeout(() => {
      unsub();
      reject(new Error(`Timed out waiting for store condition: ${label}`));
    }, 5000);
    unsub = store.subscribe((next) => {
      if (predicate(next)) {
        clearTimeout(timer);
        unsub();
        resolve(next);
      }
    });
  });
}
