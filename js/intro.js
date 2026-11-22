import { shouldShowIntro, startIntro } from '/intro/src/index.js';

// This async entry follows the heading, independent of other module graphs.
// The gate owns the tab key and all suppression rules. The page never waits.
performance.mark('intro:gate');
if (await shouldShowIntro(window)) {
  performance.mark('intro:start');
  startIntro({
    nameElement: document.querySelector('.hero-name'),
    onDone: () => performance.mark('intro:removed'),
  });
}
