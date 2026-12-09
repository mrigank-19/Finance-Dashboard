import { useEffect, useRef } from "react";
import { prefersReducedMotion } from "./motion";

const VARS = ["--accent", "--pos", "--c2", "--c4", "--c5"];

// One canvas for the whole app. Anything can call celebrate() from motion.js to set it off.
function Confetti() {
  const ref = useRef(null);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas.getContext("2d");
    let parts = [];
    let frame = 0;
    let bursts = 0;

    const fit = () => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = window.innerWidth * ratio;
      canvas.height = window.innerHeight * ratio;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    };

    const step = () => {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
      parts = parts.filter((p) => p.life > 0 && p.y < window.innerHeight + 40);
      for (const p of parts) {
        p.vy += 0.32;
        p.vx *= 0.992;
        p.x += p.vx;
        p.y += p.vy;
        p.rot += p.vr;
        p.life -= 1;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.rot);
        ctx.globalAlpha = Math.min(1, p.life / 30);
        ctx.fillStyle = p.color;
        if (p.round) {
          ctx.beginPath();
          ctx.arc(0, 0, p.size / 2, 0, Math.PI * 2);
          ctx.fill();
        } else {
          ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.6);
        }
        ctx.restore();
      }
      frame = parts.length ? requestAnimationFrame(step) : 0;
    };

    const burst = (event) => {
      if (prefersReducedMotion()) return;
      fit();
      const style = getComputedStyle(document.documentElement);
      const colors = VARS.map((v) => style.getPropertyValue(v).trim()).filter(Boolean);
      const x = event.detail?.x ?? window.innerWidth / 2;
      const y = event.detail?.y ?? window.innerHeight * 0.34;
      for (let i = 0; i < 90; i += 1) {
        const angle = (-Math.PI * (0.12 + Math.random() * 0.76));   // fan upwards
        const speed = 6 + Math.random() * 9;
        parts.push({
          x, y, vx: Math.cos(angle) * speed, vy: Math.sin(angle) * speed,
          size: 6 + Math.random() * 6, rot: Math.random() * 6, vr: (Math.random() - 0.5) * 0.4,
          life: 80 + Math.random() * 60, round: Math.random() < 0.3,
          color: colors[i % colors.length] || "#4f46e5",
        });
      }
      bursts += 1;
      canvas.dataset.bursts = String(bursts);
      if (!frame) frame = requestAnimationFrame(step);
    };

    window.addEventListener("fin-celebrate", burst);
    window.addEventListener("resize", fit);
    fit();
    return () => {
      window.removeEventListener("fin-celebrate", burst);
      window.removeEventListener("resize", fit);
      cancelAnimationFrame(frame);
    };
  }, []);

  return <canvas ref={ref} className="confetti" aria-hidden="true" data-bursts="0" />;
}

export default Confetti;
