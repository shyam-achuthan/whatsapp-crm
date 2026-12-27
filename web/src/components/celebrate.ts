/** One short burst in the brand colour when someone wins a deal. */
export function celebrate() {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = document.createElement("div");
  box.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:60";
  box.setAttribute("aria-hidden", "true");
  const brand = getComputedStyle(document.querySelector("[style*='--brand']") ?? document.documentElement).getPropertyValue("--brand"), colors = [brand, "#221510", "#e8c07a", "#1c6b3c"];
  const runs = Array.from({ length: 56 }, (_, i) => {
    const p = document.createElement("i"), a = Math.PI * (1.15 + Math.random() * 0.7), v = 260 + Math.random() * 340, x = Math.cos(a) * v, y = Math.sin(a) * v;
    p.style.cssText = `position:absolute;left:50%;top:62%;width:${6 + Math.random() * 5}px;height:${9 + Math.random() * 6}px;border-radius:2px;background:${colors[i % 4]}`;
    box.append(p);
    return p.animate([{ transform: "translate(0,0) rotate(0)", opacity: 1 }, { transform: `translate(${x}px,${y}px) rotate(${Math.random() * 360}deg)`, opacity: 1, offset: 0.35, easing: "cubic-bezier(.4,0,1,1)" }, { transform: `translate(${x * 1.35}px,${y + 620}px) rotate(${Math.random() * 1080}deg)`, opacity: 0 }], { duration: 1500 + Math.random() * 500, easing: "cubic-bezier(0,.6,.3,1)", fill: "forwards" }).finished;
  });
  document.body.append(box);
  void Promise.allSettled(runs).then(() => box.remove());
}
