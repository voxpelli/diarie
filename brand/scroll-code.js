// With scripting disabled, the HTML keeps every sample reachable. Once we
// can measure the text, only a horizontally scrollable sample needs a stop.
const samples = document.querySelectorAll('pre[tabindex]');

function updateStops () {
  for (const sample of samples) {
    if (sample.scrollWidth > sample.clientWidth) sample.setAttribute('tabindex', '0');
    else sample.removeAttribute('tabindex');
  }
}

if (globalThis.ResizeObserver) {
  const observer = new globalThis.ResizeObserver(updateStops);
  for (const sample of samples) observer.observe(sample);
  // A font can change text width without resizing the box.
  document.fonts.addEventListener('loadingdone', updateStops);
  updateStops();
}
