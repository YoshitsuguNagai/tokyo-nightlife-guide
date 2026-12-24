(() => {
// Load optional same-origin analytics controller on public static pages.
// It alone owns consent and may load the Google tag only after approval.
if(!document.getElementById('tng-analytics-js')){
 const analytics=document.createElement('script');
 analytics.id='tng-analytics-js';analytics.src='/assets/analytics.js?v=1';
 document.head.append(analytics);
}

 for (const gallery of document.querySelectorAll('[data-photo-carousel]')) {
  const track = gallery.querySelector('.venet-track');
  const slides = Array.from(track.children);
  const controls = gallery.querySelector('.venet-controls');
  const counter = controls.querySelector('.venet-counter');
  const prev = controls.querySelector('[data-slide="-1"]');
  const next = controls.querySelector('[data-slide="1"]');
  let frame = 0;
  const last = slides.length - 1;
  const clamp = value => Math.max(0, Math.min(last, value));
  const current = () => clamp(Math.round(track.scrollLeft / (track.clientWidth || 1)));
  const refresh = () => {
   const i = current();
   const label = (i + 1) + ' / ' + slides.length;
   if (counter.textContent !== label) counter.textContent = label;
   prev.setAttribute('aria-disabled', String(i === 0));
   next.setAttribute('aria-disabled', String(i === last));
  };
  const move = i => {
   const target = clamp(i);
   if (target === current()) return;
   const behavior = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth';
   track.scrollTo({left: target * track.clientWidth, behavior});
  };
  prev.addEventListener('click', () => move(current() - 1));
  next.addEventListener('click', () => move(current() + 1));
  track.addEventListener('scroll', () => {
   if (frame) return;
   frame = requestAnimationFrame(() => { frame = 0; refresh(); });
  }, {passive:true});
  track.addEventListener('keydown', event => {
   if (event.target !== track) return;
   const keys = {ArrowLeft: current() - 1, ArrowRight: current() + 1, Home: 0, End: last};
   if (!Object.hasOwn(keys, event.key)) return;
   event.preventDefault();
   move(keys[event.key]);
  });
  refresh();
  controls.hidden = false;
 }
})();
