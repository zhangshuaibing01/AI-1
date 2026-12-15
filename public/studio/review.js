(() => {
  const picker = document.getElementById("reviewpage");
  const page = Number(picker.value);
  const go = n => { if(n && n !== page) location.assign(n+".html"); };
  picker.addEventListener("change", () => go(Number(picker.value)));
  window.addEventListener("pageshow", () => { picker.value = String(page); });
  document.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button) return;
    const nav = document.querySelector("#navlinks") || document.querySelector("#nav");
    const tabs = document.querySelector("#tabs");
    const index = root => [...root.querySelectorAll("button")].indexOf(button);
    let next;
    if (nav?.contains(button)) next = [1,2,9,10,11,12][index(nav)];
    else if (page >= 2 && page <= 8 && tabs?.contains(button)) next = [2,3,4,5,6,7,8,9][index(tabs)];
    if (next && next !== page) {
      event.preventDefault();
      event.stopImmediatePropagation();
      go(next);
    }
  }, true);
  document.addEventListener("submit", e => e.preventDefault(), true);
  document.addEventListener("DOMContentLoaded", () => {
    const nav = document.querySelector("#navlinks") || document.querySelector("#nav");
    if (nav?.querySelectorAll("button").length === 6) document.body.dataset.reviewReady = "yes";
  });
})();